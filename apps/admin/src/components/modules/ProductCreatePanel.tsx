'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { DcIcon } from '@/components/dc/DcIcon'
import { AdminSwitchRow } from '@/components/ui/AdminSwitch'
import {
  DcChip,
  DcField,
  DcInput,
  DcPill,
  DcReadinessList,
  DcSectionCard,
  DcStickyPublishBar,
  DcStorefrontPreview,
  DcTextarea,
} from '@/components/dc/product/DcProductFormPrimitives'
import { DcProductMediaSlots } from '@/components/dc/product/DcProductMediaSlots'
import { FONT, formatTaka } from '@/components/dc/tokens'
import { toastOk, toastFail, toastInfo, toastWarn } from '@/lib/admin/feedback'
import { locateAndFocusFormError } from '@/lib/admin/form-error-locator'
import { confirmCategoryHomepageImage, confirmProductCreated } from '@/lib/admin/catalog-save'
import { revalidateWebCache } from '@/lib/api/revalidate'
import { buildCategoryPicker, menuIconFor } from '@/lib/admin/category-picker'
import {
  colourInputValue,
  DEFAULT_COLOUR_HEX,
  eyeDropperSupported,
  isValidHex,
  nearestColourName,
  normalizeHex,
  pickColourWithEyeDropper,
  sanitizeHexTyping,
  swatchCss,
} from '@/lib/admin/colour-names'
import {
  mediaFolderForDept,
  SIZE_PRESETS,
  deptHasNoSize,
  sizeChipsForDept,
  sizeDeptFromSlugOrName,
  type SizeDeptKey,
} from '@/lib/admin/size-presets'
import {
  mergeFitAndProductType,
  parseTagsInput,
  resolveSellingPrices,
} from '@/lib/admin/product-form-utils'
import { ProductPriceFields } from '@/components/modules/product-form/ProductPriceFields'
import { BrandSelectChips } from '@/components/modules/product-form/BrandSelectChips'
import { CollectionSelectChips } from '@/components/modules/product-form/CollectionSelectChips'
import { isJhingephoolCollectionSlug, isSareeCategorySlug } from '@splaro/types'
import {
  buildDescriptionDraft,
  buildSeoDraft,
  polishBanglaDescription,
  splitBilingualDescription,
} from '@/lib/admin/product-description-draft'
import { isAiJobFailed, parseAiProductOutput } from '@/lib/admin/parse-ai-product'
import {
  useAdminSession,
  useBrands,
  useCategoryTree,
  useCollections,
  useCreateProduct,
  usePermission,
} from '@/lib/api/hooks'
import {
  clearProductDraft,
  draftAgeLabel,
  loadProductDraft,
  saveProductDraft,
  type ProductDraftSnapshot,
} from '@/lib/admin/product-draft'
import { PERMISSION_DENIED_TITLE } from '@/lib/auth/permissions'
import { ApiOfflineBanner } from '@/components/modules/PlatformUi'
import { generateAIProduct } from '@/lib/api/finance'
import { fetchProduct, fetchProducts, type ApiProduct } from '@/lib/api/products'
import { useAdminConnection } from '@/lib/hooks/use-admin-connection'
import { fetchSkuIdentity, type SkuIdentity } from '@/lib/admin/variant-sku'
import { BN_COPY, EN_COPY, filterToScript, gateScript, scriptWarning } from '@/lib/admin/bilingual-copy'
import { useAdminNavigate } from '@/lib/navigation/client-nav'
import {
  CreateVariantMatrix,
  type CreateVariantLine,
} from '@/components/modules/product-form/CreateVariantMatrix'
import {
  AiAssistantBody,
  MagicDescriptionField,
  type AiCopySuggestion,
  type AiTone,
} from '@/components/modules/product-form/ProductAiAssist'
import {
  CategorySearch,
  type CategorySearchItem,
} from '@/components/modules/product-form/CategorySearch'

interface ProductCreatePanelProps {
  moduleHref: string
}


/**
 * Size run for a category, or `''` for categories that genuinely have none
 * (saree, wallet, watch). `null` means "leave whatever the operator typed".
 */
function sizesForCategory(name: string, slug?: string | null): string | null {
  const key = sizeDeptFromSlugOrName(`${name} ${slug ?? ''}`)
  if (key === 'default') return null
  return SIZE_PRESETS[key]
}

type ColorRow = { id: string; name: string; hex: string; imageUrl: string }

function newColorId() {
  return `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

/** Fields an AI fill may change, and how the result line names them. */
const AI_FIELD_LABELS = {
  name: 'title',
  nameBn: 'Bangla title',
  descriptionEn: 'description',
  descriptionBn: 'Bangla description',
  tags: 'tags',
  careInstructions: 'care',
  metaTitle: 'SEO',
  metaDescription: 'SEO',
} as const
type AiFieldKey = keyof typeof AI_FIELD_LABELS

const AI_KEY_HINT = 'AI could not write this. Add an AI key in AI Command Brain.'

export function ProductCreatePanel({ moduleHref }: ProductCreatePanelProps) {
  const { navigate } = useAdminNavigate()
  const qc = useQueryClient()
  const { api } = useAdminConnection(30_000)
  const apiOffline = api.pulse === 'offline'
  const createProduct = useCreateProduct()
  const canCreateProducts = usePermission('products', 'create')
  const { data: categoryTreeData, isLoading: catsLoading } = useCategoryTree()
  const categories = useMemo(
    () => categoryTreeData?.categories ?? [],
    [categoryTreeData?.categories],
  )
  const { data: collectionsData } = useCollections()
  const collections = collectionsData?.collections ?? []
  const { data: brandsData } = useBrands()
  const brands = brandsData?.brands ?? []
  const [aiLoading, setAiLoading] = useState(false)
  const [activeJump, setActiveJump] = useState('np-menu')
  const [aiTone, setAiTone] = useState<AiTone>('Sophisticated')
  /** What the last assistant fill changed, kept so it can be undone. */
  const [aiFill, setAiFill] = useState<{
    labels: string[]
    previous: Partial<Record<AiFieldKey, string>>
  } | null>(null)
  const [descAiBusy, setDescAiBusy] = useState(false)
  const [descSuggestion, setDescSuggestion] = useState<AiCopySuggestion | null>(null)
  const [seoAiBusy, setSeoAiBusy] = useState(false)
  const [descLang, setDescLang] = useState<'en' | 'bn'>('en')
  /** Search engine listing shows the preview; fields open on Edit, as in Shopify. */
  const [seoEditing, setSeoEditing] = useState(false)
  const [variantLines, setVariantLines] = useState<CreateVariantLine[]>([])
  const [altText, setAltText] = useState('')
  const [colorRows, setColorRows] = useState<ColorRow[]>([
    { id: newColorId(), name: '', hex: DEFAULT_COLOUR_HEX, imageUrl: '' },
  ])
  const [activeColorId, setActiveColorId] = useState('')
  const [departmentId, setDepartmentId] = useState('')
  const [subDepartmentId, setSubDepartmentId] = useState('')
  const [handleOverride, setHandleOverride] = useState('')
  const [homepageBusy, setHomepageBusy] = useState(false)
  const { data: adminSession } = useAdminSession()
  const draftScope = adminSession?.id ?? ''
  const [draftOffer, setDraftOffer] = useState<ProductDraftSnapshot | null>(null)
  const [draftReady, setDraftReady] = useState(false)
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null)


  const [form, setForm] = useState({
    name: '',
    nameBn: '',
    shortDescription: '',
    descriptionNotes: '',
    descriptionEn: '',
    descriptionBn: '',
    metaTitle: '',
    metaDescription: '',
    basePrice: '',
    compareAtPrice: '',
    costPrice: '',
    sku: '',
    defaultStock: '10',
    lowStockThreshold: '5',
    tags: '',
    weavingType: '',
    collectionId: '',
    brandId: '',
    productType: '',
    categoryId: '',
    imageUrls: [] as string[],
    videoUrl: '',
    sizes: 'S, M, L, XL, XXL',
    isPublished: true,
    status: 'PUBLISHED',
    isHidden: false,
    isFeatured: false,
    isNewArrival: false,
    isBestSeller: false,
    fabricContent: '',
    fitType: 'Regular',
    occasion: '',
    careInstructions: '',
    season: '',
    weight: '',
    badge: '',
    rmCode: '',
    barcode: '',
    qrCode: '',
    publishAt: '',
  })

  const set = (key: keyof typeof form, value: string | boolean) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  // An AI request takes seconds and the operator keeps typing meanwhile; the
  // reply is merged into the form as it is when the reply lands, not as it was
  // when the button was pressed.
  const formRef = useRef(form)
  useEffect(() => {
    formRef.current = form
  }, [form])

  // Offer the last draft once the session (and therefore the per-admin key) is
  // known. Never applied on its own — a stale draft silently overwriting a
  // fresh form is worse than losing it.
  useEffect(() => {
    if (draftReady) return
    if (adminSession === undefined) return
    setDraftOffer(loadProductDraft(draftScope))
    setDraftReady(true)
  }, [adminSession, draftReady, draftScope])

  const restoreDraft = useCallback(() => {
    const snapshot = draftOffer
    if (!snapshot) return
    setForm((prev) => ({ ...prev, ...(snapshot.form as Partial<typeof prev>) }))
    if (snapshot.colorRows.length > 0) {
      setColorRows(snapshot.colorRows)
      setActiveColorId(snapshot.colorRows[0]?.id ?? '')
    }
    setDepartmentId(snapshot.departmentId)
    setSubDepartmentId(snapshot.subDepartmentId)
    setHandleOverride(snapshot.handleOverride)
    setAltText(snapshot.altText)
    setDraftOffer(null)
    toastOk('Draft restored', 'Nothing is saved to the catalog until you publish.')
  }, [draftOffer])

  const discardDraft = useCallback(() => {
    clearProductDraft(draftScope)
    setDraftOffer(null)
    setDraftSavedAt(null)
  }, [draftScope])

  // Autosave. Held back while a draft is being offered so an empty form cannot
  // overwrite the very snapshot the operator is deciding about.
  useEffect(() => {
    if (!draftReady || draftOffer) return
    const timer = setTimeout(() => {
      saveProductDraft(draftScope, {
        form,
        colorRows,
        departmentId,
        subDepartmentId,
        handleOverride,
        altText,
      })
      setDraftSavedAt(Date.now())
    }, 800)
    return () => clearTimeout(timer)
  }, [
    altText,
    colorRows,
    departmentId,
    draftOffer,
    draftReady,
    draftScope,
    form,
    handleOverride,
    subDepartmentId,
  ])

  useEffect(() => {
    if (!activeColorId && colorRows[0]) setActiveColorId(colorRows[0].id)
  }, [activeColorId, colorRows])

  useEffect(() => {
    if (!form.imageUrls.length) return
    setColorRows((rows) =>
      rows.map((row, index) => ({
        ...row,
        imageUrl: row.imageUrl || form.imageUrls[index] || '',
      })),
    )
  }, [form.imageUrls])

  const activeColorRow = useMemo(
    () => colorRows.find((row) => row.id === activeColorId) ?? colorRows[0],
    [activeColorId, colorRows],
  )

  const sizeList = useMemo(
    () => form.sizes.split(',').map((s) => s.trim()).filter(Boolean),
    [form.sizes],
  )

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === form.categoryId),
    [categories, form.categoryId],
  )

  const sizeDeptKey: SizeDeptKey = useMemo(() => {
    // Leaf category wins: "Women > Saree" is sizeless even though the Women
    // department has a size run.
    if (selectedCategory) {
      const leaf = sizeDeptFromSlugOrName(`${selectedCategory.name} ${selectedCategory.slug}`)
      if (leaf !== 'default') return leaf
    }
    const dept = categories.find((c) => c.id === departmentId)
    if (dept) return sizeDeptFromSlugOrName(`${dept.name} ${dept.slug}`)
    return 'default'
  }, [categories, departmentId, selectedCategory])

  const sizeChips = useMemo(() => sizeChipsForDept(sizeDeptKey), [sizeDeptKey])
  // Saree / wallet / watch: variants are colour-only, so a size run is neither
  // required nor shown.
  const sizeless = deptHasNoSize(sizeDeptKey)

  // SPL-{CAT}-{MODEL} for the SKU preview. Read-only peek — no counter is
  // consumed until the product is actually saved.
  const [skuIdentity, setSkuIdentity] = useState<SkuIdentity | null>(null)
  useEffect(() => {
    if (!form.categoryId) {
      setSkuIdentity(null)
      return
    }
    let cancelled = false
    void fetchSkuIdentity({ categoryId: form.categoryId })
      .then((identity) => {
        if (!cancelled) setSkuIdentity(identity)
      })
      .catch(() => {
        // Preview only — fall back to the manual base-SKU field.
        if (!cancelled) setSkuIdentity(null)
      })
    return () => {
      cancelled = true
    }
  }, [form.categoryId])

  const mediaUploadFolder = useMemo(() => {
    const dept = categories.find((c) => c.id === departmentId)
    return mediaFolderForDept(dept ? `${dept.name} ${dept.slug}` : selectedCategory?.slug)
  }, [categories, departmentId, selectedCategory])

  const setHomepageTile = useCallback(
    async (url: string) => {
      if (!form.categoryId || !selectedCategory) {
        toastFail('Pick a category first')
        return
      }
      setHomepageBusy(true)
      try {
        const ok = await confirmCategoryHomepageImage(
          form.categoryId,
          url,
          selectedCategory.name,
        )
        if (ok) {
          void qc.invalidateQueries({ queryKey: ['categories'] })
          void qc.invalidateQueries({ queryKey: ['categories', 'tree'] })
          void revalidateWebCache(['storefront-categories', 'storefront-products'])
        }
      } finally {
        setHomepageBusy(false)
      }
    },
    [form.categoryId, qc, selectedCategory],
  )

  const activeColors = useMemo(
    () => colorRows.filter((row) => row.name.trim()),
    [colorRows],
  )
  const variantCount = Math.max(1, sizeList.length) * Math.max(1, activeColors.length || 1)

  // The product's own category is kept in the picker even when it is hidden,
  // so an edit does not quietly drop the category it was filed under.
  const categoryPicker = useMemo(
    () => buildCategoryPicker(categories, categoryTreeData?.tree, { keepIds: [form.categoryId] }),
    [categories, categoryTreeData?.tree, form.categoryId],
  )

  const subcategories = useMemo(
    () => (departmentId ? categoryPicker.subcategoriesForDepartment(departmentId) : []),
    [departmentId, categoryPicker],
  )

  const subDepartments = useMemo(
    () => (subDepartmentId ? categoryPicker.childrenOf(subDepartmentId) : []),
    [subDepartmentId, categoryPicker],
  )

  useEffect(() => {
    if (!form.categoryId || !categories.length || departmentId) return
    const dept = categoryPicker.departmentForCategory(form.categoryId)
    if (dept) setDepartmentId(dept)
    const selected = categories.find((c) => c.id === form.categoryId)
    if (selected?.parentId && selected.parentId !== dept) {
      setSubDepartmentId(selected.parentId)
    }
  }, [form.categoryId, categories.length, categoryPicker, departmentId, categories])

  const hasDescriptionCopy = Boolean(form.descriptionEn.trim() || form.descriptionBn.trim())

  const categoryName = selectedCategory?.name ?? ''

  const applyDescriptionDraft = useCallback(
    (silent = false) => {
      const name = form.name.trim()
      const english = form.descriptionEn.trim()
      const bangla = form.descriptionBn.trim()
      const notes = form.descriptionNotes.trim()
      const source = english || bangla || notes
      if (!source) {
        if (!silent) toastFail('Product description বা short brief লিখুন — তারপর draft হবে।')
        return
      }
      const notesDraft = name ? `${name} — ${notes}` : notes
      const seo = buildSeoDraft(name, source)
      setForm((prev) => ({
        ...prev,
        descriptionEn: english || (bangla ? prev.descriptionEn : notesDraft),
        descriptionBn: bangla || prev.descriptionBn,
        metaTitle: prev.metaTitle.trim() || seo.title,
        metaDescription: prev.metaDescription.trim() || seo.description,
      }))
      if (!silent) toastOk('Premium description + SEO draft ready', 'desc-draft')
    },
    [form.name, form.descriptionEn, form.descriptionBn, form.descriptionNotes],
  )

  const addColorRow = () => {
    setColorRows((rows) => [
      ...rows,
      { id: newColorId(), name: '', hex: DEFAULT_COLOUR_HEX, imageUrl: form.imageUrls[rows.length] ?? '' },
    ])
  }

  const applyHexToColour = (id: string, rawHex: string, opts?: { fillName?: boolean }) => {
    const hex = normalizeHex(rawHex)
    if (!hex) return
    const name = nearestColourName(hex)
    setColorRows((rows) =>
      rows.map((row) => {
        if (row.id !== id) return row
        const nextName =
          opts?.fillName !== false && (!row.name.trim() || row.name === nearestColourName(row.hex))
            ? name
            : row.name
        return { ...row, hex, name: nextName }
      }),
    )
  }

  const commitHexField = (id: string, raw: string) => {
    const hex = normalizeHex(raw)
    if (hex) {
      applyHexToColour(id, hex, { fillName: true })
      return
    }
    // Incomplete / invalid on blur — restore a safe swatch, keep Custom name if user typed one
    setColorRows((rows) =>
      rows.map((row) => (row.id === id ? { ...row, hex: DEFAULT_COLOUR_HEX } : row)),
    )
    if (raw.trim() && raw.trim() !== '#') {
      toastWarn('Hex must be #RGB or #RRGGBB — restored default', 'hex-invalid')
    }
  }

  const eyeDropColour = async (id: string) => {
    if (!eyeDropperSupported()) {
      toastWarn('Eyedropper needs Chrome or Edge — use the colour wheel instead.')
      return
    }
    const picked = await pickColourWithEyeDropper()
    if (!picked) return
    setColorRows((rows) =>
      rows.map((row) => (row.id === id ? { ...row, hex: picked.hex, name: picked.name } : row)),
    )
    toastOk(`${picked.name} · ${picked.hex}`, 'colour-pick')
  }

  const updateColorRow = (id: string, patch: Partial<ColorRow>) => {
    setColorRows((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const removeColorRow = (id: string) => {
    setColorRows((rows) => (rows.length <= 1 ? rows : rows.filter((row) => row.id !== id)))
  }

  const applyCategorySizes = (categoryId: string) => {
    const deptId = categoryPicker.departmentForCategory(categoryId)
    const dept = categories.find((c) => c.id === deptId)
    const cat = categories.find((c) => c.id === categoryId)
    // Prefer the leaf category: "Women > Saree" must resolve to the saree rule,
    // not to the Women department's XS–XXL run.
    const preset =
      (cat ? sizesForCategory(cat.name, cat.slug) : null) ??
      (dept ? sizesForCategory(dept.name, dept.slug) : null)
    // `''` is meaningful — it clears the size run for sizeless categories.
    if (preset !== null) set('sizes', preset)
  }

  const applyDepartmentSizes = (deptId: string) => {
    const dept = categories.find((c) => c.id === deptId)
    const preset = dept ? sizesForCategory(dept.name, dept.slug) : null
    if (preset !== null) set('sizes', preset)
  }

  const selectCategory = (categoryId: string) => {
    set('categoryId', categoryId)
    applyCategorySizes(categoryId)
    const cat = categories.find((row) => row.id === categoryId)
    const jhinge = collections.find((row) => isJhingephoolCollectionSlug(row.slug))
    const saree =
      cat && (isSareeCategorySlug(cat.slug) || isSareeCategorySlug(cat.name))
    if (jhinge && form.collectionId === jhinge.id && !saree) {
      set('collectionId', '')
      toastWarn('ঝিঙেফুল is saree-only — collection cleared.')
    }
  }

  const handleDepartmentChange = (deptId: string) => {
    setDepartmentId(deptId)
    setSubDepartmentId('')
    set('categoryId', '')
    if (deptId) applyDepartmentSizes(deptId)
  }

  const handleSubcategoryChange = (categoryId: string) => {
    if (!categoryId) {
      setSubDepartmentId('')
      set('categoryId', '')
      return
    }
    const children = categoryPicker.childrenOf(categoryId)
    if (children.length > 0) {
      // Has its own children (e.g. Kids → Girls Wear) — open the next level but
      // keep this one selected, so the product is filed even if the operator
      // never picks a narrower type.
      setSubDepartmentId(categoryId)
      selectCategory(categoryId)
      return
    }
    setSubDepartmentId('')
    selectCategory(categoryId)
  }

  const handleSubTypeChange = (categoryId: string) => {
    if (!categoryId) {
      set('categoryId', '')
      return
    }
    selectCategory(categoryId)
  }

  /** Every category the menu tiles can reach, with its path, for the search box. */
  const categorySearchItems = useMemo<CategorySearchItem[]>(() => {
    const items: CategorySearchItem[] = []
    for (const dept of categoryPicker.departments) {
      for (const sub of categoryPicker.subcategoriesForDepartment(dept.id)) {
        items.push({ id: sub.id, label: sub.name, path: dept.name })
        for (const child of categoryPicker.childrenOf(sub.id)) {
          items.push({ id: child.id, label: child.name, path: `${dept.name} › ${sub.name}` })
        }
      }
    }
    return items
  }, [categoryPicker])

  /** Same result as clicking the menu tile, then the category (and type). */
  const pickCategoryFromSearch = (item: CategorySearchItem) => {
    const deptId = categoryPicker.departmentForCategory(item.id)
    if (!deptId) return
    if (deptId !== departmentId) handleDepartmentChange(deptId)
    const isSub = categoryPicker.subcategoriesForDepartment(deptId).some((c) => c.id === item.id)
    if (isSub) {
      handleSubcategoryChange(item.id)
      return
    }
    const parent = categories.find((c) => c.id === item.id)?.parentId ?? ''
    if (parent) setSubDepartmentId(parent)
    handleSubTypeChange(item.id)
  }

  const applyBanglaPolish = () => {
    if (!form.name.trim() && !form.descriptionBn.trim()) {
      toastFail('Product name বা কিছু বাংলা লিখুন — তারপর polish হবে।')
      return
    }
    const bn = polishBanglaDescription({
      name: form.name,
      fabric: form.fabricContent,
      fit: form.fitType,
      occasion: form.occasion,
      notes: form.descriptionNotes,
      existing: form.descriptionBn,
    })
    set('descriptionBn', bn)
    toastOk('বাংলা বিবরণ polished', 'bn-polish')
  }

  const aiBusy = aiLoading || descAiBusy || seoAiBusy

  /**
   * One call to the product copywriter, shared by the description sparkle, the
   * assistant and the SEO card. Returns null after telling the operator why.
   */
  const requestAiCopy = async () => {
    const f = formRef.current
    const brief = f.descriptionNotes.trim()
    if (!f.name.trim() && !f.fabricContent.trim() && !brief && !f.descriptionEn.trim() && !f.descriptionBn.trim()) {
      toastFail('Write the product name or a line about it first, so AI has something to work from.')
      return null
    }
    try {
      const job = (await generateAIProduct(
        {
          // Empty when only a brief was given — the model names the product
          // from the brief instead of from a placeholder.
          productName: f.name.trim(),
          // Operator's own copy is the brief — everything else is derived from
          // it rather than invented from the product name.
          ...(f.descriptionEn.trim()
            ? { description: f.descriptionEn.trim() }
            : f.descriptionBn.trim()
              ? { description: f.descriptionBn.trim() }
              : brief
                ? { description: brief }
                : {}),
          // A note next to existing copy is guidance for the rewrite.
          ...(brief && (f.descriptionEn.trim() || f.descriptionBn.trim()) ? { instructions: brief } : {}),
          ...(f.descriptionBn.trim() ? { descriptionBn: f.descriptionBn.trim() } : {}),
          ...(f.nameBn.trim() ? { nameBn: f.nameBn.trim() } : {}),
          fabric: f.fabricContent,
          color: activeColors[0]?.name || undefined,
          category: categoryName || undefined,
          price: f.basePrice ? Number(f.basePrice) : undefined,
          occasion: f.occasion || undefined,
          size: f.sizes,
          imageUrl: f.imageUrls[0] || undefined,
          tone: aiTone,
        },
        'admin',
      )) as { status?: string; errorMsg?: string | null; outputData?: Record<string, unknown> }

      if (isAiJobFailed(job)) {
        toastFail(job.errorMsg ?? AI_KEY_HINT, 'ai-create-fail')
        return null
      }
      return parseAiProductOutput(job.outputData ?? {})
    } catch (err) {
      toastFail(err instanceof Error ? err.message : AI_KEY_HINT, 'ai-create-fail')
      return null
    }
  }

  /** Assistant: fill the page from one line, keeping what can be undone. */
  const handleAIGenerate = async () => {
    setAiLoading(true)
    try {
      const out = await requestAiCopy()
      if (!out) return
      const prev = formRef.current
      const title = out.title ?? out.seoTitle ?? ''
      const cleanName = (title.split(' — ')[0]?.split(' | ')[0] ?? title).trim()
      const en = out.description ?? out.longDescription
      const bn = out.descriptionBn

      // A name the operator typed is theirs. Only fall back to the model's
      // title when the field was left blank — renaming a product out from
      // under someone is exactly the "AI changed my stuff" complaint.
      const next: Record<AiFieldKey, string> = {
        name: prev.name.trim() || cleanName || prev.name,
        nameBn: prev.nameBn.trim() || out.nameBn || prev.nameBn,
        descriptionEn: en || prev.descriptionEn,
        descriptionBn: bn || prev.descriptionBn,
        tags: prev.tags.trim() || out.tags?.join(', ') || prev.tags,
        careInstructions: prev.careInstructions.trim() || out.careInstructions || prev.careInstructions,
        metaTitle: out.seoTitle ?? out.metaTitle ?? prev.metaTitle,
        metaDescription: out.seoMetaDescription ?? out.metaDescription ?? prev.metaDescription,
      }
      const changed = (Object.keys(next) as AiFieldKey[]).filter((k) => next[k] !== prev[k])
      if (changed.length === 0) {
        toastWarn('AI had nothing new to add. Try a longer note.', 'ai-create-empty')
        return
      }
      const previous: Partial<Record<AiFieldKey, string>> = {}
      const patch: Partial<Record<AiFieldKey, string>> = {}
      for (const k of changed) {
        previous[k] = prev[k]
        patch[k] = next[k]
      }
      setForm((cur) => ({ ...cur, ...patch }))
      setDescSuggestion(null)
      const labels = [...new Set(changed.map((k) => AI_FIELD_LABELS[k]))]
      setAiFill({ labels, previous })
      toastOk(`AI filled in ${labels.join(', ')}. Not saved until you publish.`, 'ai-create-ok')
    } finally {
      setAiLoading(false)
    }
  }

  const undoAiFill = () => {
    if (!aiFill) return
    setForm((cur) => ({ ...cur, ...aiFill.previous }))
    setAiFill(null)
    toastInfo('AI changes undone.')
  }

  /** Description sparkle: a suggestion the operator keeps or discards. */
  const generateDescriptionSuggestion = async () => {
    setDescAiBusy(true)
    setDescSuggestion(null)
    try {
      const out = await requestAiCopy()
      if (!out) return
      const en = out.description ?? out.longDescription
      const bn = out.descriptionBn
      if (!en && !bn) {
        toastWarn('AI returned no description. Add a short note and try again.', 'ai-desc-empty')
        return
      }
      setDescSuggestion({ ...(en ? { en } : {}), ...(bn ? { bn } : {}) })
    } finally {
      setDescAiBusy(false)
    }
  }

  const keepDescriptionSuggestion = () => {
    const s = descSuggestion
    if (!s) return
    setForm((cur) => ({
      ...cur,
      descriptionEn: s.en ?? cur.descriptionEn,
      descriptionBn: s.bn ?? cur.descriptionBn,
    }))
    setDescSuggestion(null)
    toastOk('Description added. Not saved until you publish.', 'ai-desc-keep')
  }

  /** SEO card: title and meta description written from the copy on the page. */
  const generateSeo = async () => {
    setSeoAiBusy(true)
    try {
      const out = await requestAiCopy()
      if (!out) return
      const title = out.seoTitle ?? out.metaTitle
      const description = out.seoMetaDescription ?? out.metaDescription
      if (!title && !description) {
        toastWarn('AI returned no SEO copy. Try again.', 'ai-seo-empty')
        return
      }
      setForm((cur) => ({
        ...cur,
        metaTitle: title ?? cur.metaTitle,
        metaDescription: description ?? cur.metaDescription,
      }))
      toastOk('SEO title and description written. Not saved until you publish.', 'ai-seo-ok')
    } finally {
      setSeoAiBusy(false)
    }
  }

  const handleSubmit = async () => {
    if (!canCreateProducts) {
      toastFail('আপনার রোল অনুযায়ী পণ্য তৈরি করার অনুমতি নেই (Permission denied)')
      return
    }
    if (!departmentId || !form.categoryId) {
      locateAndFocusFormError('np-menu', 'মেন্যু ও ক্যাটাগরি সিলেক্ট করুন — পণ্যটির ক্যাটাগরি আবশ্যক।')
      return
    }
    if (!form.name.trim()) {
      locateAndFocusFormError('np-basics', 'প্রোডাক্টের নাম লিখুন — English title আবশ্যক।', 'np-field-name')
      return
    }
    const { sellingPrice, compareAt } = resolveSellingPrices(form.basePrice, form.compareAtPrice)
    if (!sellingPrice || sellingPrice <= 0) {
      locateAndFocusFormError('np-pricing', 'সঠিক বিক্রয় মূল্য দিন — Regular price ৳ ০ এর বেশি হতে হবে।', 'np-field-price')
      return
    }
    const costPrice = form.costPrice.trim() ? Number(form.costPrice) : undefined
    if (!sizeless && !sizeList.length) {
      locateAndFocusFormError('np-matrix', 'সাইজ সিলেক্ট করুন — অন্তত একটি সাইজ নির্বাচন করুন।')
      return
    }
    if (!activeColors.some((c) => c.name.trim())) {
      locateAndFocusFormError('np-colours', 'কালারের নাম দিন — অন্তত একটি রঙের নাম লিখুন।')
      return
    }
    if (activeColors.length > 0) {
      const badHex = activeColors.find((row) => !isValidHex(row.hex))
      if (badHex) {
        locateAndFocusFormError('np-colours', `“${badHex.name || 'কালার'}” এর হেক্স কোড সঠিক নয় — #RRGGBB ফরম্যাট ব্যবহার করুন।`)
        return
      }
    }
    if (form.isPublished && form.imageUrls.length === 0) {
      locateAndFocusFormError('np-media', 'প্রোডাক্টের ছবি আপলোড করুন — লাইভ পাবলিশ করার জন্য অন্তত ১টি ছবি প্রয়োজন।')
      return
    }
    if (activeColors.length > 1) {
      const colourImages = activeColors.map(
        (row) => (row.imageUrl || form.imageUrls[0] || '').trim(),
      )
      const missing = colourImages.some((url) => !url)
      const unique = new Set(colourImages.filter(Boolean))
      if (missing || unique.size < activeColors.length) {
        locateAndFocusFormError(
          'np-colours',
          'প্রতিটি কালারের জন্য আলাদা ছবি নির্বাচন করুন — যাতে স্টোরে কালার ক্লিকে ছবি পরিবর্তিত হয়।',
        )
        return
      }
    }
    if (!variantLines.length) {
      locateAndFocusFormError('np-matrix', 'ভেরিয়েন্ট যোগ করুন — সাইজ ও কালার অনুযায়ী ভেরিয়েন্ট তৈরি করুন।')
      return
    }
    if (form.isPublished && !variantLines.some((v) => v.isActive && v.price > 0)) {
      locateAndFocusFormError('np-matrix', 'একটি সক্রিয় ভেরিয়েন্ট প্রয়োজন যার বিক্রয় মূল্য ০ টাকার বেশি।')
      return
    }

    // English and Bangla are stored apart so the storefront can show one
    // language at a time — never both stacked in the same block.
    let description = filterToScript(form.descriptionEn.trim(), 'en')
    const descriptionBn = form.descriptionBn.trim()
    let metaTitle = form.metaTitle.trim()
    let metaDescription = form.metaDescription.trim()

    if (!description) {
      const draft = buildDescriptionDraft({
        name: form.name,
        notes: form.descriptionNotes,
        fabric: form.fabricContent,
        fit: form.fitType,
        occasion: form.occasion,
        category: categoryName,
      })
      description = splitBilingualDescription(draft).en
    }
    if (!metaTitle || !metaDescription) {
      const seo = buildSeoDraft(form.name, description)
      metaTitle = metaTitle || seo.title
      metaDescription = metaDescription || seo.description
    }

    try {
      const colorsPayload =
        activeColors.length > 0
          ? activeColors.map((row) => ({
              name: row.name.trim(),
              hex: normalizeHex(row.hex) ?? DEFAULT_COLOUR_HEX,
              ...(row.imageUrl || form.imageUrls[0]
                ? { image: row.imageUrl || form.imageUrls[0] }
                : {}),
            }))
          : undefined

      const tags = parseTagsInput(form.tags)
      const fitType = mergeFitAndProductType(form.productType, form.fitType)

      const payload = {
        name: form.name.trim(),
        ...(form.nameBn.trim() ? { nameBn: form.nameBn.trim() } : {}),
        basePrice: sellingPrice,
        ...(compareAt ? { compareAtPrice: compareAt } : {}),
        ...(costPrice && costPrice > 0 ? { costPrice } : {}),
        ...(form.sku.trim() ? { sku: form.sku.trim() } : {}),
        ...(form.shortDescription.trim() ? { shortDescription: form.shortDescription.trim() } : {}),
        ...(tags.length ? { tags } : {}),
        ...(form.weavingType ? { weavingType: form.weavingType } : {}),
        ...(form.collectionId ? { collectionId: form.collectionId } : {}),
        ...(form.brandId ? { brandId: form.brandId } : {}),
        ...(form.lowStockThreshold ? { lowStockThreshold: Number(form.lowStockThreshold) || 5 } : {}),
        isPublished: form.isPublished,
        isHidden: form.isHidden,
        status: form.status,
        sizes: sizeList,
        fabricContent: form.fabricContent,
        fitType,
        description,
        ...(descriptionBn ? { descriptionBn } : {}),
        metaTitle,
        metaDescription,
        categoryId: form.categoryId,
        ...(form.occasion.trim() ? { occasion: form.occasion.trim() } : {}),
        ...(form.careInstructions.trim() ? { careInstructions: form.careInstructions.trim() } : {}),
        ...(form.season ? { season: form.season } : {}),
        isFeatured: form.isFeatured,
        isNewArrival: form.isNewArrival,
        isBestSeller: form.isBestSeller,
        ...(form.weight.trim() ? { weight: Number(form.weight) } : {}),
        ...(form.badge.trim() ? { badge: form.badge.trim() } : {}),
        ...(form.rmCode.trim() ? { rmCode: form.rmCode.trim() } : {}),
        ...(form.publishAt ? { publishAt: new Date(form.publishAt).toISOString() } : {}),
        ...(form.imageUrls[0] ? { imageUrl: form.imageUrls[0] } : {}),
        ...(form.imageUrls.length ? { imageUrls: form.imageUrls } : {}),
        ...(form.videoUrl.trim() ? { videoUrl: form.videoUrl.trim() } : {}),
        ...(colorsPayload ? { colors: colorsPayload } : {}),
        ...(form.defaultStock ? { defaultStock: Number(form.defaultStock) || 10 } : {}),
        variants: variantLines.map((line) => ({
          size: line.size,
          colorName: line.colorName,
          colorHex: line.colorHex,
          ...(line.image ? { image: line.image } : {}),
          ...(line.sku ? { sku: line.sku } : {}),
          ...(line.barcode ? { barcode: line.barcode } : {}),
          price: line.price > 0 ? line.price : sellingPrice,
          compareAtPrice: line.compareAtPrice ?? compareAt ?? null,
          stock: line.stock,
          isActive: true,
        })),
      }
      const productId = await confirmProductCreated(
        {
          name: form.name.trim(),
          basePrice: sellingPrice,
          isPublished: form.isPublished,
          categoryId: form.categoryId,
          status: form.status,
        },
        () => createProduct.mutateAsync(payload),
      )
      if (productId) {
        // Only a verified create retires the draft.
        clearProductDraft(draftScope)
        navigate(`${moduleHref}/${productId}/edit`)
      }
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'Failed to create product. Is API running on :4000?')
    }
  }

  const canSubmit =
    canCreateProducts &&
    Boolean(
      form.name.trim() &&
        form.categoryId &&
        form.basePrice &&
        Number(form.basePrice) > 0 &&
        (sizeless || sizeList.length > 0),
    )

  const handleSlug = useMemo(() => {
    if (handleOverride.trim()) return handleOverride.trim()
    return form.name
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/^-+|-+$/g, '')
  }, [form.name, handleOverride])

  const pathLabel = useMemo(() => {
    const dept = categories.find((c) => c.id === departmentId)
    const cat = selectedCategory
    if (dept && cat) return `${dept.name} › ${cat.name}`
    if (dept) return dept.name
    if (cat) return cat.name
    return 'Pick a menu'
  }, [categories, departmentId, selectedCategory])

  const readyChecks = useMemo(() => {
    const checks = [
      {
        ok: Boolean(departmentId && form.categoryId),
        label: 'Menu & category',
        sub: 'Storefront path must be set before publish',
        jumpTo: 'np-menu',
      },
      {
        ok: Boolean(form.name.trim()),
        label: 'English title',
        sub: 'Drives the handle and SEO title',
        jumpTo: 'np-basics',
        fieldId: 'np-field-name',
      },
      {
        ok: form.imageUrls.length > 0,
        label: 'At least one photo',
        sub: 'First image becomes the card thumbnail',
        jumpTo: 'np-media',
      },
      {
        ok: activeColors.some((c) => c.name.trim()),
        label: 'One colour named',
        sub: 'Colours carry hex + per-size stock',
        jumpTo: 'np-colours',
      },
      {
        ok: sizeless || sizeList.length > 0,
        label: sizeless ? 'One size' : 'Size run',
        sub: sizeless ? 'This category has no size run' : 'Variants are colours × sizes',
        jumpTo: 'np-matrix',
      },
      {
        ok: Number(form.basePrice) > 0,
        label: 'Selling price',
        sub: 'Regular price in BDT',
        jumpTo: 'np-pricing',
        fieldId: 'np-field-price',
      },
      {
        ok: hasDescriptionCopy,
        label: 'Description',
        sub: 'Write it, or let AI draft it',
        jumpTo: 'np-basics',
        fieldId: 'np-field-description',
      },
    ]
    const done = checks.filter((c) => c.ok).length
    const pct = Math.round((done / checks.length) * 100)
    const blockers = checks.filter((c) => !c.ok)
    return { checks, pct, blockers }
  }, [
    departmentId,
    form.categoryId,
    form.name,
    form.imageUrls.length,
    form.basePrice,
    activeColors,
    sizeList.length,
    sizeless,
    hasDescriptionCopy,
  ])

  const jumpItems = [
    { id: 'np-menu', label: 'Menu', done: Boolean(departmentId && form.categoryId), active: activeJump === 'np-menu' },
    { id: 'np-basics', label: 'Basics', done: Boolean(form.name.trim()), active: activeJump === 'np-basics' },
    { id: 'np-media', label: 'Media', done: form.imageUrls.length > 0, active: activeJump === 'np-media' },
    { id: 'np-colours', label: 'Colours', done: activeColors.some((c) => c.name.trim()), active: activeJump === 'np-colours' },
    { id: 'np-pricing', label: 'Pricing', done: Number(form.basePrice) > 0, active: activeJump === 'np-pricing' },
    { id: 'np-matrix', label: 'Variants', done: variantCount > 0 && (sizeless || sizeList.length > 0), active: activeJump === 'np-matrix' },
    { id: 'np-identifiers', label: 'Identifiers', done: Boolean(skuIdentity), active: activeJump === 'np-identifiers' },
    { id: 'np-inventory', label: 'Inventory', done: Boolean(form.sku.trim() || form.weight.trim()), active: activeJump === 'np-inventory' },
    { id: 'np-org', label: 'Organize', done: Boolean(form.collectionId || form.tags.trim()), active: activeJump === 'np-org' },
    { id: 'np-seo', label: 'SEO', done: Boolean(form.metaTitle.trim()), active: activeJump === 'np-seo' },
    { id: 'np-publish', label: 'Publish', done: canSubmit, active: activeJump === 'np-publish' },
  ]

  useEffect(() => {
    const ids = jumpItems.map((j) => j.id)
    const nodes = ids
      .map((id) => document.getElementById(id))
      .filter((n): n is HTMLElement => Boolean(n))
    if (!nodes.length) return
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
        if (visible?.target?.id) setActiveJump(visible.target.id)
      },
      { rootMargin: '-20% 0px -55% 0px', threshold: [0.1, 0.35, 0.6] },
    )
    for (const n of nodes) io.observe(n)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jump ids are stable labels
  }, [form.name, form.imageUrls.length, form.categoryId, departmentId])

  useEffect(() => {
    const follow = () => {
      const id = window.location.hash.slice(1)
      if (!id.startsWith('np-')) return
      // DcSectionCard opens itself on the same hash; scroll once it has.
      window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
    }
    follow()
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])

  const [cloneQuery, setCloneQuery] = useState('')
  const [cloneResults, setCloneResults] = useState<ApiProduct[]>([])
  const [cloneBusy, setCloneBusy] = useState(false)

  // Debounced catalog search for the clone picker. Typing a name is the whole
  // interaction — no modal, no separate screen.
  useEffect(() => {
    const term = cloneQuery.trim()
    if (term.length < 2) {
      setCloneResults([])
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      void fetchProducts({ search: term, limit: 6, page: 1 })
        .then((res) => {
          if (!cancelled) setCloneResults(res.products ?? [])
        })
        .catch(() => {
          if (!cancelled) setCloneResults([])
        })
    }, 320)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [cloneQuery])

  /**
   * Clone copies everything that describes the product and nothing that
   * identifies it: SKU, barcode, RM/QR codes and the handle are left blank so
   * the API mints fresh ones — copying them would collide on the unique index
   * and fail the create. The copy also lands as a draft, never live.
   */
  const cloneFromProduct = useCallback(
    async (productId: string) => {
      setCloneBusy(true)
      try {
        const source = await fetchProduct(productId)
        const variants = source.variants ?? []
        const sizes = [...new Set(variants.map((v) => (v.size ?? '').trim()).filter(Boolean))]
        const colourMap = new Map<string, ColorRow>()
        for (const v of variants) {
          const name = (v.colorName ?? v.color ?? '').trim()
          if (!name || colourMap.has(name.toLowerCase())) continue
          colourMap.set(name.toLowerCase(), {
            id: newColorId(),
            name,
            hex: normalizeHex(v.colorHex ?? '') ?? DEFAULT_COLOUR_HEX,
            imageUrl: v.image ?? '',
          })
        }
        const images = (source.images ?? [])
          .slice()
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((img) => img.url)
          .filter(Boolean)
        const split = splitBilingualDescription(source.description ?? '')

        setForm((prev) => ({
          ...prev,
          name: `${source.name} Copy`,
          nameBn: '',
          shortDescription: source.shortDescription ?? '',
          descriptionEn: split.en,
          descriptionBn: split.bn,
          metaTitle: '',
          metaDescription: '',
          basePrice: String(Number(source.basePrice) || ''),
          compareAtPrice: source.compareAtPrice ? String(Number(source.compareAtPrice)) : '',
          costPrice: source.costPrice ? String(Number(source.costPrice)) : '',
          // Identity fields stay empty on purpose — see the comment above.
          sku: '',
          barcode: '',
          rmCode: '',
          qrCode: '',
          tags: (source.tags ?? []).join(', '),
          collectionId: source.collections?.[0]?.collectionId ?? '',
          brandId: source.brandId ?? '',
          categoryId: source.categoryId ?? '',
          imageUrls: images,
          sizes: sizes.length ? sizes.join(', ') : prev.sizes,
          fabricContent: source.fabricContent ?? '',
          fitType: source.fitType ?? prev.fitType,
          occasion: source.occasion ?? '',
          careInstructions: source.careInstructions ?? '',
          season: source.season ?? '',
          weight: source.weight ? String(Number(source.weight)) : '',
          badge: source.badge ?? '',
          lowStockThreshold: String(source.lowStockThreshold ?? 5),
          publishAt: '',
          // A clone is never born live — the operator publishes after review.
          isPublished: false,
          status: 'DRAFT',
        }))
        setHandleOverride('')
        if (colourMap.size > 0) {
          const rows = [...colourMap.values()]
          setColorRows(rows)
          setActiveColorId(rows[0]?.id ?? '')
        }
        if (source.categoryId) {
          const dept = categoryPicker.departmentForCategory(source.categoryId)
          if (dept) setDepartmentId(dept)
        }
        setCloneQuery('')
        setCloneResults([])
        toastOk(
          `Copied from “${source.name}”`,
          'SKU, barcode and handle stay blank — saved as draft until you publish.',
        )
      } catch (err) {
        toastFail(err instanceof Error ? err.message : 'Could not load that product')
      } finally {
        setCloneBusy(false)
      }
    },
    [categoryPicker],
  )

  /**
   * A blocker used to only scroll to the section — the operator still had to
   * hunt for the field inside it. Now the field is focused and flashed, so the
   * fix is where the cursor already is.
   */
  const focusBlockerField = useCallback((target: { jumpTo?: string | undefined; fieldId?: string | undefined }) => {
    const { fieldId } = target
    if (!fieldId) return
    if (fieldId === 'np-field-description') setDescLang('en')
    window.setTimeout(() => {
      const el = document.getElementById(fieldId)
      if (!(el instanceof HTMLElement)) return
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        el.focus({ preventScroll: true })
      }
      const host = el.closest('.dc-pform-field') ?? el
      host.classList.remove('dc-pform-flash')
      // Reflow so the animation restarts when the same blocker is tapped twice.
      void (host as HTMLElement).offsetWidth
      host.classList.add('dc-pform-flash')
      window.setTimeout(() => host.classList.remove('dc-pform-flash'), 1400)
    }, 30)
  }, [])

  const showSeoFields = seoEditing || form.metaDescription.length > 155 || form.metaTitle.length > 70
  const priced = resolveSellingPrices(form.basePrice, form.compareAtPrice)
  const priceNum = priced.sellingPrice || 0
  const compareNum = priced.compareAt || 0
  const costNum = Number(form.costPrice) || 0
  const margin = priceNum > 0 && costNum > 0 ? priceNum - costNum : 0
  const marginPct = priceNum > 0 && costNum > 0 ? Math.round((margin / priceNum) * 100) : 0
  const filledMediaCount = form.imageUrls.filter(Boolean).length
  const publishModeLabel = form.isPublished ? 'Publish now' : form.publishAt ? 'Scheduled draft' : 'Draft only'

  const publishLive = () => {
    set('isPublished', true)
    set('status', 'PUBLISHED')
    void handleSubmit()
  }

  const publishDraft = () => {
    set('isPublished', false)
    set('status', 'DRAFT')
    void handleSubmit()
  }

  return (
    <div className="dc-product-create" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {apiOffline ? (
        <ApiOfflineBanner message="You are offline. Saving will work again once the connection is back." />
      ) : null}

      {!canCreateProducts ? (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 12,
            border: '1px solid var(--warn-bd, var(--line))',
            background: 'var(--warn-soft, var(--surface-2))',
            font: `600 12.5px/1.4 ${FONT}`,
            color: 'var(--ink-2)',
          }}
        >
          {PERMISSION_DENIED_TITLE} — your role cannot create products.
        </div>
      ) : null}

      {draftOffer ? (
        <div className="dc-draft-banner" role="status">
          <span className="dc-draft-banner__icon" aria-hidden>
            <DcIcon name="icon-rotate-ccw" size={14} />
          </span>
          <span className="dc-draft-banner__copy">
            <span className="dc-draft-banner__title">
              Unsaved draft from {draftAgeLabel(draftOffer.savedAt)}
            </span>
            <span className="dc-draft-banner__sub">
              {typeof draftOffer.form.name === 'string' && draftOffer.form.name.trim()
                ? `“${draftOffer.form.name}”`
                : 'Untitled product'}{' '}
              — restore it, or start clean.
            </span>
          </span>
          <button type="button" className="dc-draft-banner__primary" onClick={restoreDraft}>
            Restore draft
          </button>
          <button type="button" className="dc-draft-banner__ghost" onClick={discardDraft}>
            Discard
          </button>
        </div>
      ) : null}

      <div className="dc-product-create__layout">
        <div className="dc-product-create__main">
          <DcSectionCard
            id="np-basics"
            num="01"
            title="Title & description"
            headless
            hint="Start with the title customers read first. The English title drives the handle; Bangla title shows on language switch."
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                gap: 12,
              }}
            >
              <DcField
                label={EN_COPY.titleLabel}
                hint={scriptWarning(form.name, 'en') ?? EN_COPY.titleHint}
                tone={scriptWarning(form.name, 'en') ? 'warn' : undefined}
              >
                <DcInput
                  id="np-field-name"
                  value={form.name}
                  placeholder={EN_COPY.titlePlaceholder}
                  onChange={(e) => {
                    const nextName = gateScript(form.name, e.target.value, 'en')
                    set('name', nextName)
                    if (!form.categoryId && (form.sizes === SIZE_PRESETS.default || form.sizes === SIZE_PRESETS.pants)) {
                      const dept = sizeDeptFromSlugOrName(nextName)
                      if (dept === 'pants') set('sizes', SIZE_PRESETS.pants)
                      else if (form.sizes === SIZE_PRESETS.pants && dept === 'default') set('sizes', SIZE_PRESETS.default)
                    }
                  }}
                  onBlur={() => {
                    if (!form.descriptionEn.trim() && !form.descriptionBn.trim() && form.name.trim()) {
                      applyDescriptionDraft(true)
                    }
                  }}
                />
              </DcField>
              <DcField
                label={BN_COPY.titleLabel}
                hint={scriptWarning(form.nameBn, 'bn') ?? BN_COPY.titleHint}
                tone={scriptWarning(form.nameBn, 'bn') ? 'warn' : undefined}
              >
                <DcInput
                  value={form.nameBn}
                  placeholder={BN_COPY.titlePlaceholder}
                  onChange={(e) => set('nameBn', gateScript(form.nameBn, e.target.value, 'bn'))}
                />
              </DcField>
            </div>
            <MagicDescriptionField
              label="Description"
              textareaId={descLang === 'en' ? 'np-field-description' : 'np-field-description-bn'}
              hasText={Boolean(form.descriptionEn.trim() || form.descriptionBn.trim())}
              warning={
                descLang === 'en'
                  ? scriptWarning(form.descriptionEn, 'en')
                  : scriptWarning(form.descriptionBn, 'bn')
              }
              brief={form.descriptionNotes}
              onBriefChange={(next) => set('descriptionNotes', next)}
              tone={aiTone}
              onToneChange={setAiTone}
              busy={descAiBusy}
              blocked={aiBusy && !descAiBusy}
              suggestion={descSuggestion}
              onGenerate={() => void generateDescriptionSuggestion()}
              onKeep={keepDescriptionSuggestion}
              onDiscard={() => setDescSuggestion(null)}
              langs={[
                { id: 'en', label: 'English', filled: Boolean(form.descriptionEn.trim()) },
                { id: 'bn', label: 'বাংলা', filled: Boolean(form.descriptionBn.trim()) },
              ]}
              lang={descLang}
              onLang={(id) => setDescLang(id === 'bn' ? 'bn' : 'en')}
              toolbarExtra={
                descLang === 'bn' ? (
                  <button type="button" className="dc-magic-btn dc-magic-btn--plain" onClick={applyBanglaPolish}>
                    {BN_COPY.polishButton}
                  </button>
                ) : null
              }
            >
              {/* Both stay mounted so a checklist jump or autosave never loses one. */}
              <DcTextarea
                id="np-field-description"
                rows={6}
                hidden={descLang !== 'en'}
                value={form.descriptionEn}
                onChange={(e) => set('descriptionEn', gateScript(form.descriptionEn, e.target.value, 'en'))}
                placeholder={EN_COPY.descriptionPlaceholder}
              />
              <DcTextarea
                id="np-field-description-bn"
                rows={6}
                hidden={descLang !== 'bn'}
                lang="bn"
                value={form.descriptionBn}
                onChange={(e) => set('descriptionBn', gateScript(form.descriptionBn, e.target.value, 'bn'))}
                placeholder={BN_COPY.descriptionPlaceholder}
              />
            </MagicDescriptionField>
          </DcSectionCard>
          <DcSectionCard
            id="np-media"
            num="02"
            title="Media"
            hint="Add the main card photo first, then fill Front / Back / Detail slots. Uploads stay under the selected menu folder."
            badge={<DcPill>{`${filledMediaCount} of 6 filled`}</DcPill>}
          >
            <DcProductMediaSlots
              imageUrls={form.imageUrls}
              videoUrl={form.videoUrl}
              altText={altText}
              onImageUrlsChange={(urls) => setForm((prev) => ({ ...prev, imageUrls: urls }))}
              onVideoUrlChange={(url) => setForm((prev) => ({ ...prev, videoUrl: url }))}
              onAltChange={setAltText}
              disabled={aiLoading}
              uploadFolder={mediaUploadFolder}
              excludeUrls={form.imageUrls}
              {...(form.categoryId ? { categoryId: form.categoryId } : {})}
              {...(selectedCategory?.name ? { categoryName: selectedCategory.name } : {})}
              {...(selectedCategory?.image !== undefined
                ? { categoryImage: selectedCategory.image }
                : {})}
              onSetHomepageImage={setHomepageTile}
              homepageBusy={homepageBusy}
            />
          </DcSectionCard>
          <DcSectionCard
            id="np-menu"
            num="00"
            title="Category"
            hint="Pick the storefront menu first — categories and suggested sizes follow from it."
            badge={<DcPill>{pathLabel}</DcPill>}
          >
            <CategorySearch
              items={categorySearchItems}
              selectedId={form.categoryId}
              onPick={pickCategoryFromSearch}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              <span
                style={{
                  font: `600 11.5px/1 ${FONT}`,
                  color: 'var(--ink-3)',
                }}
              >
                Menu
              </span>
              {catsLoading ? (
                <span style={{ font: `500 12.5px/1 ${FONT}`, color: 'var(--ink-3)' }}>Loading menus…</span>
              ) : (
                <div className="dc-menu-grid">
                  {categoryPicker.departments.map((d) => {
                    const on = departmentId === d.id
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleDepartmentChange(d.id)}
                        className={`dc-menu-tile${on ? ' dc-menu-tile--on' : ''}`}
                        aria-pressed={on}
                      >
                        <span className="dc-menu-tile__icon">
                          <DcIcon name={menuIconFor(d.name)} size={16} />
                        </span>
                        <span className="dc-menu-tile__text">
                          <span className="dc-menu-tile__label">{d.name}</span>
                          {on ? <span className="dc-menu-tile__hint">Selected</span> : null}
                        </span>
                        {on ? (
                          <span className="dc-menu-tile__tick" aria-hidden>
                            <DcIcon name="icon-check" size={11} />
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
                paddingTop: 14,
                borderTop: '1px solid var(--line)',
              }}
            >
              <span
                style={{
                  font: `600 11.5px/1 ${FONT}`,
                  color: 'var(--ink-3)',
                }}
              >
                Category{departmentId ? ` in ${categories.find((c) => c.id === departmentId)?.name ?? ''}` : ''}
              </span>
              {!departmentId ? (
                <span style={{ font: `400 13px/1.45 ${FONT}`, color: 'var(--ink-3)' }}>
                  Choose a menu above to see categories here.
                </span>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {subcategories.map((c) => (
                    <DcChip
                      key={c.id}
                      on={form.categoryId === c.id || subDepartmentId === c.id}
                      onClick={() => handleSubcategoryChange(c.id)}
                    >
                      {c.name}
                    </DcChip>
                  ))}
                  {subcategories.length === 0 && !catsLoading ? (
                    <span style={{ font: `500 12.5px/1 ${FONT}`, color: 'var(--ink-3)' }}>
                      No categories under this menu yet.
                    </span>
                  ) : null}
                </div>
              )}
              {subDepartments.length > 0 ? (
                <>
                  <span
                    style={{
                      font: `600 11.5px/1 ${FONT}`,
                      color: 'var(--ink-3)',
                      paddingTop: 4,
                    }}
                  >
                    Step 3 · Type in {categories.find((c) => c.id === subDepartmentId)?.name ?? ''}
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {subDepartments.map((c) => (
                      <DcChip
                        key={c.id}
                        on={form.categoryId === c.id}
                        onClick={() => handleSubTypeChange(c.id)}
                      >
                        {c.name}
                      </DcChip>
                    ))}
                  </div>
                </>
              ) : null}
              {departmentId && sizeList.length > 0 ? (
                <span style={{ font: `400 12px/1.4 ${FONT}`, color: 'var(--ink-3)' }}>
                  Suggested sizes: {sizeList.slice(0, 6).join(', ')}
                  {sizeList.length > 6 ? '…' : ''} — edit under Variants.
                </span>
              ) : null}
            </div>
          </DcSectionCard>
          <DcSectionCard id="np-details" num="—" title="Product details">
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: 12,
              }}
            >
              <DcField label="Fabric · কাপড়">
                <DcInput value={form.fabricContent} onChange={(e) => set('fabricContent', e.target.value)} />
              </DcField>
              <DcField label="Care · যত্ন">
                <DcInput
                  value={form.careInstructions}
                  onChange={(e) => set('careInstructions', e.target.value)}
                />
              </DcField>
              <DcField label="Occasion">
                <DcInput value={form.occasion} onChange={(e) => set('occasion', e.target.value)} />
              </DcField>
            </div>
          </DcSectionCard>
          <DcSectionCard
            id="np-pricing"
            num="04"
            title="Price"
            hint="Main + sale auto-fills %. Type % to set sale. Customer pays the sale price."
          >
            <ProductPriceFields
              mainPrice={form.basePrice}
              salePrice={form.compareAtPrice}
              onMainChange={(next) => set('basePrice', next)}
              onSaleChange={(next) => set('compareAtPrice', next)}
            />
            <div className="dc-price-cost">
              <DcField label="Cost per item · ৳" hint="Never shown to customers.">
                <DcInput
                  inputMode="decimal"
                  value={form.costPrice}
                  onChange={(e) => set('costPrice', e.target.value)}
                  placeholder="0"
                />
              </DcField>
              <DcField
                label="Profit"
                hint="Cost is above the selling price."
                tone={priceNum > 0 && costNum > 0 && margin < 0 ? 'warn' : undefined}
              >
                <DcInput
                  readOnly
                  tabIndex={-1}
                  value={priceNum > 0 && costNum > 0 ? formatTaka(margin) : '—'}
                />
              </DcField>
              <DcField label="Margin">
                <DcInput
                  readOnly
                  tabIndex={-1}
                  value={priceNum > 0 && costNum > 0 ? `${marginPct}%` : '—'}
                />
              </DcField>
            </div>
          </DcSectionCard>
          <DcSectionCard
            id="np-colours"
            num="03"
            title="Colours"
            hint="Full colour wheel + pen (eyedropper) on the product photo — name fills automatically."
            badge={<DcPill>{`${activeColors.length || colorRows.length} colour${(activeColors.length || colorRows.length) === 1 ? '' : 's'}`}</DcPill>}
          >
            <div className="dc-colour-list" role="list" aria-label="Colours">
              <div className="dc-colour-list__head" aria-hidden>
                <span />
                <span>Colour name</span>
                <span>Code</span>
                <span />
              </div>
              {colorRows.map((row) => {
                const on = activeColorId === row.id
                const badHex = Boolean(row.hex) && !isValidHex(row.hex)
                return (
                  <div key={row.id} role="listitem" className="dc-colour-row" data-on={on ? 'true' : 'false'}>
                    <label
                      className="dc-colour-row__swatch"
                      title="Pick colour"
                      style={{ background: swatchCss(row.hex) }}
                    >
                      <input
                        type="color"
                        value={colourInputValue(row.hex)}
                        aria-label={`Pick colour for ${row.name.trim() || 'this colour'}`}
                        onChange={(e) => {
                          setActiveColorId(row.id)
                          applyHexToColour(row.id, e.target.value, { fillName: true })
                        }}
                        onFocus={() => setActiveColorId(row.id)}
                      />
                    </label>
                    <DcInput
                      value={row.name}
                      placeholder="e.g. Maroon"
                      aria-label="Colour name"
                      onChange={(e) => updateColorRow(row.id, { name: e.target.value })}
                      onFocus={() => setActiveColorId(row.id)}
                    />
                    <DcInput
                      value={row.hex}
                      aria-label="Colour code"
                      aria-invalid={badHex || undefined}
                      onChange={(e) => {
                        const typed = sanitizeHexTyping(e.target.value)
                        const n = normalizeHex(typed)
                        if (n) applyHexToColour(row.id, n, { fillName: true })
                        else updateColorRow(row.id, { hex: typed })
                      }}
                      onBlur={(e) => commitHexField(row.id, e.target.value)}
                      onFocus={() => setActiveColorId(row.id)}
                      placeholder={DEFAULT_COLOUR_HEX}
                      style={badHex ? { borderColor: 'var(--bad)', color: 'var(--bad)' } : undefined}
                    />
                    <span className="dc-colour-row__tools">
                      <button
                        type="button"
                        className="dc-colour-row__btn"
                        title="Pick a colour from the photo"
                        aria-label="Pick a colour from the photo"
                        onClick={() => {
                          setActiveColorId(row.id)
                          void eyeDropColour(row.id)
                        }}
                      >
                        <DcIcon name="icon-pipette" size={14} />
                      </button>
                      <button
                        type="button"
                        className="dc-colour-row__btn"
                        title="Remove colour"
                        aria-label={`Remove ${row.name.trim() || 'colour'}`}
                        disabled={colorRows.length <= 1}
                        onClick={() => removeColorRow(row.id)}
                      >
                        <DcIcon name="icon-trash-2" size={14} />
                      </button>
                    </span>
                  </div>
                )
              })}
            </div>
            <button
              type="button"
              onClick={addColorRow}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                height: 34,
                padding: '0 13px',
                borderRadius: 999,
                border: '1px solid transparent',
                background: 'var(--dc-btn-fill)',
                color: 'var(--ink-2)',
                cursor: 'pointer',
                font: `600 12.5px/1 ${FONT}`,
                alignSelf: 'flex-start',
              }}
            >
              <DcIcon name="icon-plus" size={13} />
              Add colour
            </button>
          </DcSectionCard>
          <DcSectionCard
            id="np-matrix"
            num="05"
            title="Variants"
            hint={
              sizeless
                ? 'Price is Main / Sale above. Name colours, set stock each, then check the preview. SKU and barcode generate on save.'
                : 'Price is Main / Sale above. Pick sizes, set stock each, then review the table. Menu switches the size chips.'
            }
            badge={<DcPill>{variantLines.length || variantCount} variants</DcPill>}
          >
            <CreateVariantMatrix
              productName={form.name}
              sizeChips={sizeChips}
              sizeDeptKey={sizeDeptKey}
              colors={colorRows}
              sizes={form.sizes}
              onSizesChange={(next) => set('sizes', next)}
              baseSku={form.sku}
              onBaseSkuChange={(next) => set('sku', next)}
              defaultStock={form.defaultStock}
              onDefaultStockChange={(next) => set('defaultStock', next)}
              basePrice={priced.sellingPrice ? String(priced.sellingPrice) : form.basePrice}
              compareAtPrice={priced.compareAt ? String(priced.compareAt) : ''}
              productBarcode={form.barcode}
              onProductBarcodeChange={(next) => set('barcode', next)}
              onVariantsChange={setVariantLines}
              skuIdentity={skuIdentity}
            />
          </DcSectionCard>
          <DcSectionCard
            id="np-inventory"
            num="07"
            title="Inventory & shipping"
            hint="Weight drives courier rate — Steadfast bills per 500g slab."
          >
            <span className="dc-pform-note">Stock, SKU and barcode are set per size in Variants above.</span>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: 12,
              }}
            >
              <DcField label="Reorder point" hint="Low-stock alert fires here.">
                <DcInput
                  inputMode="numeric"
                  value={form.lowStockThreshold}
                  onChange={(e) => set('lowStockThreshold', e.target.value)}
                />
              </DcField>
              <DcField label="Weight · g">
                <DcInput
                  inputMode="numeric"
                  value={form.weight}
                  onChange={(e) => set('weight', e.target.value)}
                  placeholder="e.g. 450"
                />
              </DcField>
              <DcField label="RM code">
                <DcInput value={form.rmCode} onChange={(e) => set('rmCode', e.target.value)} />
              </DcField>
            </div>
          </DcSectionCard>
          <DcSectionCard
            id="np-seo"
            num="08"
            title="Search engine listing"
            hint="This is exactly how the listing renders in Google."
            badge={
              <button
                type="button"
                className="dc-seo-edit"
                aria-expanded={showSeoFields}
                aria-controls="np-seo-fields"
                onClick={() => setSeoEditing((v) => !v)}
                title={showSeoFields ? 'Hide fields' : 'Edit title, description and URL'}
              >
                <DcIcon name={showSeoFields ? 'icon-check' : 'icon-pencil'} size={14} />
                {showSeoFields ? 'Done' : 'Edit'}
              </button>
            }
          >
            {form.metaTitle.trim() || form.name.trim() ? (
              <div className="dc-seo-preview">
                <span className="dc-seo-preview__site">SPLARO</span>
                <span className="dc-seo-preview__url">splaro.co › products › {handleSlug || '…'}</span>
                <span className="dc-seo-preview__title">{form.metaTitle.trim() || form.name.trim()}</span>
                <span className="dc-seo-preview__desc">
                  {form.metaDescription.trim() ||
                    form.descriptionEn.trim().slice(0, 155) ||
                    'Add a meta description so shoppers know what they will find.'}
                </span>
                {priceNum > 0 ? <span className="dc-seo-preview__price">{formatTaka(priceNum)} BDT</span> : null}
              </div>
            ) : (
              <span className="dc-pform-note">
                Add a title and description to see how this product might appear in a search engine listing.
              </span>
            )}
            <div className="dc-seo-ai">
              <button
                type="button"
                className="dc-magic-btn dc-magic-btn--secondary"
                onClick={() => void generateSeo()}
                disabled={aiBusy}
              >
                {seoAiBusy ? <span className="dc-magic-spinner" aria-hidden /> : <DcIcon name="icon-sparkles" size={14} />}
                {seoAiBusy ? 'Writing…' : 'Write with AI'}
              </button>
            </div>
            {showSeoFields ? (
              <div id="np-seo-fields" className="dc-seo-fields">
              <DcField label="Meta title">
                <DcInput value={form.metaTitle} onChange={(e) => set('metaTitle', e.target.value)} />
              </DcField>
              <DcField label="Meta description">
                <div style={{ position: 'relative' }}>
                  <DcTextarea
                    rows={3}
                    value={form.metaDescription}
                    onChange={(e) => set('metaDescription', e.target.value)}
                    style={{ paddingBottom: 28 }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      right: 12,
                      bottom: 10,
                      font: `600 11.5px/1 ${FONT}`, fontVariantNumeric: 'tabular-nums',
                      color:
                        form.metaDescription.length > 155
                          ? 'var(--bad)'
                          : form.metaDescription.length > 140
                            ? 'var(--warn, var(--ink-3))'
                            : 'var(--ink-3)',
                    }}
                  >
                    {form.metaDescription.length} / 155
                  </span>
                </div>
              </DcField>
              <DcField
                label="URL handle"
                hint="Changing it after publishing breaks old links."
                tone="warn"
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    // Same white, bordered field as the inputs around it.
                    border: '1px solid var(--dc-field-line, var(--line))',
                    borderRadius: 9,
                    background: 'var(--surface)',
                    overflow: 'hidden',
                  }}
                >
                  <span
                    style={{
                      padding: '0 10px',
                      font: `500 13px/38px ${FONT}`,
                      color: 'var(--ink-3)',
                      borderRight: '1px solid var(--line)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    /products/
                  </span>
                  <DcInput
                    value={handleSlug}
                    onChange={(e) => setHandleOverride(e.target.value)}
                    style={{ border: 0, borderRadius: 0, background: 'transparent' }}
                  />
                </div>
              </DcField>
              </div>
            ) : null}
          </DcSectionCard>
          {/* Read-only: SPLARO issues these, an operator never types them. Shown
              so the codes on a label can be matched back to the product. */}
          <DcSectionCard
            id="np-identifiers"
          defaultOpen={false}
            num="06"
            title="System identifiers"
            hint="Generated automatically on save — Product Code is permanent."
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: 12,
              }}
            >
              <DcField label="Product Code" hint="Customer-facing · assigned on save">
                <DcInput mono readOnly value="Assigned on save" />
              </DcField>
              <DcField label="Category Code" hint="Frozen into every variant SKU">
                <DcInput mono readOnly value={skuIdentity?.categoryCode ?? '—'} />
              </DcField>
              <DcField
                label="Style serial"
                hint={skuIdentity && !skuIdentity.exact ? 'Confirmed on save' : 'This product'}
              >
                <DcInput
                  mono
                  readOnly
                  value={skuIdentity ? String(skuIdentity.modelNumber).padStart(4, '0') : '—'}
                />
              </DcField>
            </div>
          </DcSectionCard>
          <DcStickyPublishBar
            readyPct={readyChecks.pct}
            readyDone={readyChecks.checks.filter((c) => c.ok).length}
            readyTotal={readyChecks.checks.length}
            saveNote="Publish puts it in the shop. Draft keeps it hidden."
            saveLabel="Publish"
            onSave={publishLive}
            onDraft={publishDraft}
            onDiscard={() => navigate(moduleHref)}
            saving={createProduct.isPending}
            saveDisabled={!canSubmit}
            {...(readyChecks.blockers.length > 0
              ? {
                  blockerHint: readyChecks.blockers
                    .slice(0, 2)
                    .map((b) => b.label)
                    .join(' · '),
                }
              : {})}
          />
        </div>

        <aside className="dc-product-create__side" aria-label="Status and organization">
          <DcSectionCard
            id="np-publish"
            num="09"
            title="Status"
          >
            <div className="dc-status-list" role="radiogroup" aria-label="Product status">
              {(
                [
                  {
                    key: 'DRAFT' as const,
                    label: 'Draft',
                    sub: 'Only you can see it',
                    icon: 'icon-file-pen',
                  },
                  {
                    key: 'SCHEDULED' as const,
                    label: 'Scheduled',
                    sub: form.publishAt
                      ? `Goes live ${form.publishAt.replace('T', ' · ').slice(0, 16)}`
                      : 'Pick a time below',
                    icon: 'icon-calendar-clock',
                  },
                  {
                    key: 'PUBLISHED' as const,
                    label: 'Active',
                    sub:
                      readyChecks.blockers.length > 0
                        ? `${readyChecks.blockers.length} things to add first`
                        : 'Live in the shop',
                    icon: 'icon-globe',
                  },
                ] as const
              ).map((st) => {
                const on =
                  st.key === 'DRAFT'
                    ? !form.isPublished && form.status !== 'SCHEDULED'
                    : st.key === 'SCHEDULED'
                      ? Boolean(form.publishAt) && !form.isPublished
                      : form.isPublished
                return (
                  <button
                    key={st.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className="dc-status-row"
                    data-on={on ? 'true' : 'false'}
                    onClick={() => {
                      if (st.key === 'DRAFT') {
                        set('isPublished', false)
                        set('status', 'DRAFT')
                        set('publishAt', '')
                      } else if (st.key === 'SCHEDULED') {
                        set('isPublished', false)
                        set('status', 'DRAFT')
                        if (!form.publishAt) {
                          const d = new Date()
                          d.setDate(d.getDate() + 1)
                          d.setHours(10, 0, 0, 0)
                          const pad = (n: number) => String(n).padStart(2, '0')
                          set(
                            'publishAt',
                            `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
                          )
                        }
                      } else {
                        set('isPublished', true)
                        set('status', 'PUBLISHED')
                      }
                    }}
                  >
                    <DcIcon name={st.icon} size={16} />
                    <span className="dc-status-row__text">
                      <span className="dc-status-row__label">{st.label}</span>
                      <span className="dc-status-row__sub">{st.sub}</span>
                    </span>
                    <span className="dc-status-row__dot" aria-hidden />
                  </button>
                )
              })}
            </div>

            {Boolean(form.publishAt) && !form.isPublished ? (
              <DcField label="Goes live at">
                <DcInput
                  type="datetime-local"
                  value={form.publishAt}
                  onChange={(e) => set('publishAt', e.target.value)}
                />
              </DcField>
            ) : null}

            <div className="dc-status-channel">
              <DcIcon name="icon-store" size={15} />
              <span>Online store</span>
              <span className="dc-status-channel__state" data-live={form.isPublished ? 'true' : 'false'}>
                {publishModeLabel}
              </span>
            </div>
            <div className="dc-status-flags">
              {(
                [
                  ['isFeatured', 'Featured'],
                  ['isNewArrival', 'New arrival'],
                  ['isBestSeller', 'Best seller'],
                ] as const
              ).map(([key, label]) => (
                <AdminSwitchRow
                  key={key}
                  label={label}
                  checked={Boolean(form[key])}
                  onChange={() => set(key, !form[key])}
                />
              ))}
            </div>
            {draftSavedAt ? (
              <span className="dc-status-note">Autosaved on this device {draftAgeLabel(draftSavedAt)}</span>
            ) : null}
          </DcSectionCard>

          <DcSectionCard
            id="np-ai"
            num="—"
            title="AI assistant"
            hint="Fills empty fields from one line. Nothing saves until you publish."
          >
            <AiAssistantBody
              brief={form.descriptionNotes}
              onBriefChange={(next) => set('descriptionNotes', next)}
              tone={aiTone}
              onToneChange={setAiTone}
              busy={aiLoading}
              blocked={aiBusy && !aiLoading}
              filled={aiFill?.labels ?? null}
              onFill={() => void handleAIGenerate()}
              onUndo={undoAiFill}
              onWriteWithoutAi={() => applyDescriptionDraft()}
            >
              <div className="dc-clone">
                <span className="dc-clone__label">Or copy an existing product</span>
                <input
                  className="dc-clone__input"
                  value={cloneQuery}
                  onChange={(e) => setCloneQuery(e.target.value)}
                  placeholder="Search catalog — e.g. cotton saree"
                  disabled={cloneBusy}
                  aria-label="Search a product to copy"
                />
                {cloneResults.length > 0 ? (
                  <div className="dc-clone__results">
                    {cloneResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="dc-clone__result"
                        disabled={cloneBusy}
                        onClick={() => void cloneFromProduct(item.id)}
                      >
                        <span className="dc-clone__result-name">{item.name}</span>
                        <span className="dc-clone__result-meta">
                          {formatTaka(Number(item.basePrice) || 0)}
                          {item.category?.name ? ` · ${item.category.name}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : cloneQuery.trim().length >= 2 && !cloneBusy ? (
                  <span className="dc-clone__empty">No match in the catalog.</span>
                ) : null}
                <span className="dc-clone__hint">
                  Starts as a draft with new codes.
                </span>
              </div>
            </AiAssistantBody>
          </DcSectionCard>

          <DcSectionCard
            id="np-org"
            num="07"
            title="Product organization"
            hint="Department and category decide where it appears in the mega menu."
          >
            <CollectionSelectChips
              collections={collections}
              categories={categories}
              collectionId={form.collectionId}
              categoryId={form.categoryId}
              onCollectionId={(id) => set('collectionId', id)}
              onNeedSareeCategory={(id) => {
                const dept = categoryPicker.departmentForCategory(id)
                if (dept) setDepartmentId(dept)
                selectCategory(id)
              }}
            />
            <BrandSelectChips
              brands={brands}
              brandId={form.brandId}
              onBrandId={(id) => set('brandId', id)}
            />
            <DcField label="Tags" hint="Comma separated. Tags feed shop filters, not the menu.">
              <DcInput value={form.tags} onChange={(e) => set('tags', e.target.value)} />
            </DcField>
          </DcSectionCard>

          <DcReadinessList
            items={readyChecks.checks}
            readyPct={readyChecks.pct}
            onJump={focusBlockerField}
          />

          <div id="np-preview" className="dc-product-create__preview">
            <DcStorefrontPreview
              title={form.name.trim() || 'Untitled product'}
              priceLabel={priceNum > 0 ? formatTaka(priceNum) : '৳ —'}
              {...(compareNum > priceNum ? { compareLabel: formatTaka(compareNum) } : {})}
              {...(pathLabel !== 'Pick a menu' ? { dept: pathLabel } : {})}
              {...(form.imageUrls[0] ? { imageUrl: form.imageUrls[0] } : {})}
              colors={activeColors.map((c, i) => ({
                hex: swatchCss(c.hex),
                name: c.name,
                on: (activeColorRow?.id ?? colorRows[0]?.id) === c.id || i === 0,
              }))}
              meta={`${variantCount} variants · ${filledMediaCount} media · ${publishModeLabel}`}
            />
          </div>
        </aside>
      </div>
    </div>
  )
}
