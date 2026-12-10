'use client'

import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2, AlertTriangle } from 'lucide-react'
import { DcIcon } from '@/components/dc/DcIcon'
import {
  DcChip,
  DcField,
  DcInput,
  DcPill,
  DcSectionCard,
  DcStorefrontPreview,
  DcTextarea,
} from '@/components/dc/product/DcProductFormPrimitives'
import { DcProductMediaSlots } from '@/components/dc/product/DcProductMediaSlots'
import { mediaFolderForDept } from '@/lib/admin/size-presets'
import { FONT, formatTaka } from '@/components/dc/tokens'
import {
  departmentSelectionFor,
  needsDepartmentHydration,
} from '@/lib/admin/category-hydrate'
import { buildCategoryPicker, menuIconFor } from '@/lib/admin/category-picker'
import {
  buildDescriptionDraft,
  polishBanglaDescription,
  splitBilingualDescription,
} from '@/lib/admin/product-description-draft'
import { AdminLinkButton } from '@/components/ui/AdminButton'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import { toastOk, toastFail, toastWarn } from '@/lib/admin/feedback'
import { locateAndFocusFormError } from '@/lib/admin/form-error-locator'
import { BrandSelectChips } from '@/components/modules/product-form/BrandSelectChips'
import { CollectionSelectChips } from '@/components/modules/product-form/CollectionSelectChips'
import { isJhingephoolCollectionSlug, isSareeCategorySlug } from '@splaro/types'
import {
  confirmCategoryHomepageImage,
  confirmProductArchived,
  confirmProductCreated,
  confirmProductRestored,
  confirmProductSaved,
} from '@/lib/admin/catalog-save'
import { revalidateWebCache } from '@/lib/api/revalidate'
import { buildCloneProductPayload } from '@/lib/admin/product-clone'
import { copyProductStorefrontUrl, productStorefrontUrl } from '@/lib/admin/product-storefront-url'
import { isAiJobFailed, parseAiProductOutput } from '@/lib/admin/parse-ai-product'
import { useBrands, useCategoryTree, useCollections, useProduct, useUpdateProduct, useDeleteProduct, useCreateProduct, useProductVersions, useRestoreProductVersion, useAdminSession, usePermission, useZeroProductStock } from '@/lib/api/hooks'
import { ProductVariantManager } from '@/components/modules/product-form/ProductVariantManager'
import { parseProductMedia } from '@/lib/admin/product-media-utils'
import { AdminSwitchRow } from '@/components/ui/AdminSwitch'
import {
  displayPriceFields,
  formatTagsInput,
  mergeFitAndProductType,
  parseProductSchemaMarkup,
  parseTagsInput,
  resolveSellingPrices,
  splitFitAndProductType,
} from '@/lib/admin/product-form-utils'
import { ProductPriceFields } from '@/components/modules/product-form/ProductPriceFields'
import { generateAIProduct } from '@/lib/api/finance'
import { fetchProductQR, fetchProductBarcode, productStock } from '@/lib/api/products'
import { useAdminNavigate } from '@/lib/navigation/client-nav'
import { BN_COPY, EN_COPY, filterToScript, gateScript, scriptWarning } from '@/lib/admin/bilingual-copy'
import { hasUnsavedProductWork, productUnsavedLabel } from '@/lib/admin/product-unsaved'

interface ProductEditPanelProps {
  productId: string
  moduleHref: string
  /** Kept for callers — edit always uses DC layout under DcPageHead. */
  embedded?: boolean
  /** Lets the page head mirror what the footer bar already says. */
  onUnsavedChange?: (state: { dirty: boolean; variantUnsaved: number }) => void
  /** Hands the page head the real save, instead of it clicking the DOM button. */
  onRegisterSave?: (save: () => Promise<void>) => void
}

function slugify(str: string) {
  return str
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function toDatetimeLocalValue(value: string | Date | null | undefined): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function ProductEditPanel({
  productId,
  moduleHref,
  embedded = false,
  onUnsavedChange,
  onRegisterSave,
}: ProductEditPanelProps) {
  const { navigate } = useAdminNavigate()
  const qc = useQueryClient()
  const { data: product, isLoading, isError, refetch } = useProduct(productId)
  const { data: categoryTreeData } = useCategoryTree()
  const categories = useMemo(
    () => categoryTreeData?.categories ?? [],
    [categoryTreeData?.categories],
  )
  const { data: collectionsData } = useCollections()
  const collections = collectionsData?.collections ?? []
  const { data: brandsData } = useBrands()
  const brands = brandsData?.brands ?? []
  const updateProduct = useUpdateProduct()
  const createProduct = useCreateProduct()
  const deleteProduct = useDeleteProduct()
  const { data: adminSession } = useAdminSession()
  const canEditProducts = usePermission('products', 'edit')
  const canCreateProducts = usePermission('products', 'create')
  const canDeleteProducts = usePermission('products', 'delete')
  const { data: versions = [] } = useProductVersions(productId)
  const restoreVersion = useRestoreProductVersion()
  const [saving, setSaving] = useState(false)
  const [cloning, setCloning] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [aiLoading, setAiLoading] = useState(false)
  const [fillAllLoading, setFillAllLoading] = useState(false)
  const [visibilityBusy, setVisibilityBusy] = useState<string | null>(null)
  const [homepageBusy, setHomepageBusy] = useState(false)
  const [slugEdited, setSlugEdited] = useState(false)
  const [departmentId, setDepartmentId] = useState('')
  const [subDepartmentId, setSubDepartmentId] = useState('')
  const [mediaAlt, setMediaAlt] = useState('')
  const [descLang, setDescLang] = useState<'en' | 'bn'>('en')
  const [seoEditing, setSeoEditing] = useState(false)
  const [qrGenerating, setQrGenerating] = useState(false)
  const [qrPreviewUrl, setQrPreviewUrl] = useState('')
  const [barcodeGenerating, setBarcodeGenerating] = useState(false)
  const [barcodePreviewUrl, setBarcodePreviewUrl] = useState('')
  const [variantUnsaved, setVariantUnsaved] = useState(0)
  const saveVariantsRef = useRef<(() => Promise<void>) | null>(null)
  const zeroStockMutation = useZeroProductStock()
  const { confirm, confirmDialog } = useDcConfirm()
  const [zeroingProduct, setZeroingProduct] = useState(false)

  const handleZeroProductStock = async () => {
    if (!product) return
    const confirmed = await confirm({
      title: `“${product.name}” এর স্টক ০ করবেন?`,
      subtitle: 'ওয়েবসাইট থেকেও এই প্রোডাক্ট Out of stock হয়ে যাবে।',
      confirmLabel: 'হ্যাঁ, স্টক ০ করুন',
      danger: true,
    })
    if (!confirmed) return
    setZeroingProduct(true)
    try {
      const res = await zeroStockMutation.mutateAsync({
        idOrCode: productId,
        reason: 'Physical shop stock out (Product edit screen)',
      })
      toastOk(`⚡ “${res.productName}” এর স্টক সফলভাবে ০ করা হয়েছে।`)
      void refetch()
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'Could not zero stock')
    } finally {
      setZeroingProduct(false)
    }
  }

  const handleVariantUnsaved = useCallback((count: number, save: () => Promise<void>) => {
    saveVariantsRef.current = save
    setVariantUnsaved(count)
  }, [])

  const [form, setForm] = useState({
    name: '',
    nameBn: '',
    slug: '',
    shortDescription: '',
    descriptionEn: '',
    descriptionBn: '',
    descriptionNotes: '',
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
    sizes: '',
    imageUrls: [] as string[],
    videoUrl: '',
    isPublished: false,
    status: 'DRAFT',
    isHidden: false,
    isFeatured: false,
    isNewArrival: false,
    isBestSeller: false,
    fabricContent: '',
    fitType: '',
    season: '',
    occasion: '',
    careInstructions: '',
    metaTitle: '',
    metaDescription: '',
    weight: '',
    badge: '',
    rmCode: '',
    barcode: '',
    qrCode: '',
    publishAt: '',
  })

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

  const departmentHint = useMemo(() => {
    const leaf = categories.find((c) => c.id === form.categoryId)
    const dept = categories.find((c) => c.id === departmentId)
    return [
      leaf?.name,
      leaf?.slug,
      form.name || product?.name,
      dept?.name,
      dept?.slug,
    ]
      .filter(Boolean)
      .join(' ')
  }, [categories, departmentId, form.categoryId, form.name, product?.name])

  const mediaUploadFolder = useMemo(
    () => mediaFolderForDept(departmentHint),
    [departmentHint],
  )

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === form.categoryId),
    [categories, form.categoryId],
  )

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

  // English and Bangla are saved apart — nothing merges them back together.
  const descriptionEn = form.descriptionEn.trim()
  const descriptionBn = form.descriptionBn.trim()

  useEffect(() => {
    if (!product) return
    const p = product
    const extra = p
    const categoryId = p.category?.id ?? p.categoryId ?? ''
    const schema = parseProductSchemaMarkup(extra.schemaMarkup)
    // Products saved before Bangla got its own field still carry both
    // languages in `description`, joined by a blank-line separator.
    const legacy = splitBilingualDescription(p.description ?? '')
    const en = schema.descriptionBn ? (p.description ?? '').trim() : legacy.en
    const bn = schema.descriptionBn || legacy.bn
    const prices = displayPriceFields(p.basePrice, extra.compareAtPrice)
    const fitSplit = splitFitAndProductType(p.fitType)
    const media = parseProductMedia(p.images)
    setForm({
      name: p.name,
      nameBn: schema.nameBn,
      slug: String(extra.slug ?? slugify(p.name)),
      shortDescription: String(extra.shortDescription ?? ''),
      descriptionEn: en,
      descriptionBn: bn,
      descriptionNotes: '',
      basePrice: prices.regular,
      compareAtPrice: prices.sale,
      costPrice: extra.costPrice != null ? String(extra.costPrice) : '',
      sku: String(p.sku ?? ''),
      defaultStock: '10',
      lowStockThreshold: String(extra.lowStockThreshold ?? 5),
      tags: formatTagsInput(extra.tags),
      weavingType: schema.weavingType,
      collectionId: extra.collections?.[0]?.collectionId ?? '',
      brandId: typeof extra.brandId === 'string' ? extra.brandId : '',
      productType: fitSplit.productType,
      categoryId,
      sizes: '',
      imageUrls: media.imageUrls,
      videoUrl: media.videoUrl,
      isPublished: p.isPublished,
      status: p.status ?? (p.isPublished ? 'PUBLISHED' : 'DRAFT'),
      isHidden: Boolean(extra.isHidden),
      isFeatured: Boolean(extra.isFeatured),
      isNewArrival: Boolean(extra.isNewArrival),
      isBestSeller: Boolean(extra.isBestSeller),
      fabricContent: String(p.fabricContent ?? ''),
      fitType: fitSplit.fitType,
      season: String(p.season ?? ''),
      occasion: String(p.occasion ?? ''),
      careInstructions: String(extra.careInstructions ?? ''),
      metaTitle: String(p.metaTitle ?? ''),
      metaDescription: String(p.metaDescription ?? ''),
      weight: p.weight != null ? String(p.weight) : '',
      badge: String(p.badge ?? ''),
      rmCode: String(p.rmCode ?? ''),
      barcode: String(p.barcode ?? ''),
      qrCode: String(p.qrCode ?? ''),
      publishAt: toDatetimeLocalValue(p.publishAt),
    })
    setSlugEdited(false)
    setDirty(false)
    // Cleared so the effect below works them out for whichever product this is
    // now showing. Deriving them here instead would need the category picker,
    // and the picker is rebuilt whenever `form.categoryId` changes — which made
    // this effect re-run on every category the operator chose and reset the form
    // straight back to the saved one. The category could not be changed at all.
    setDepartmentId('')
    setSubDepartmentId('')
  }, [product])

  // Open the selects on the saved category, once the category list has arrived.
  // Guarded on an empty department so it fills them in and then leaves them to
  // the operator: re-deriving after they have chosen would close the level they
  // just opened.
  useEffect(() => {
    if (!needsDepartmentHydration(form.categoryId, categories.length, departmentId)) return
    const selection = departmentSelectionFor(
      form.categoryId,
      categories,
      categoryPicker.departmentForCategory,
    )
    setDepartmentId(selection.departmentId)
    setSubDepartmentId(selection.subDepartmentId)
  }, [form.categoryId, categories, categories.length, categoryPicker, departmentId])

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setDirty(true)
  }

  const saveVisibility = useCallback(
    async (updates: {
      isPublished?: boolean
      isFeatured?: boolean
      isNewArrival?: boolean
      isBestSeller?: boolean
    }) => {
      const busyKey =
        updates.isPublished !== undefined
          ? 'live'
          : updates.isFeatured !== undefined
            ? 'featured'
            : updates.isNewArrival !== undefined
              ? 'new'
              : 'best'
      const nextPublished = updates.isPublished ?? form.isPublished
      const nextStatus = nextPublished ? 'PUBLISHED' : 'DRAFT'

      setVisibilityBusy(busyKey)
      const prevForm = {
        isPublished: form.isPublished,
        status: form.status,
        isFeatured: form.isFeatured,
        isNewArrival: form.isNewArrival,
        isBestSeller: form.isBestSeller,
      }
      const nextForm = {
        isPublished: nextPublished,
        status: nextStatus as typeof form.status,
        isFeatured: updates.isFeatured ?? form.isFeatured,
        isNewArrival: updates.isNewArrival ?? form.isNewArrival,
        isBestSeller: updates.isBestSeller ?? form.isBestSeller,
        ...(updates.isPublished === true ? { isHidden: false } : {}),
      }
      setForm((prev) => ({ ...prev, ...nextForm }))

      try {
        const ok = await confirmProductSaved(
          productId,
          {
            name: form.name.trim(),
            basePrice: Number(form.basePrice) || 0,
            isPublished: nextPublished,
            status: nextStatus,
          },
          () =>
            updateProduct.mutateAsync({
              id: productId,
              skipVersionSnapshot: true,
              ...updates,
              ...(updates.isPublished === true ? { isHidden: false } : {}),
            }),
        )
        if (!ok) {
          setForm((prev) => ({ ...prev, ...prevForm }))
        }
      } catch (err) {
        setForm((prev) => ({ ...prev, ...prevForm }))
        toastFail(err instanceof Error ? err.message : 'Could not save visibility')
      } finally {
        setVisibilityBusy(null)
      }
    },
    [form, productId, updateProduct],
  )

  const handleNameChange = (name: string) => {
    setForm((prev) => {
      const next = gateScript(prev.name, name, 'en')
      return {
        ...prev,
        name: next,
        slug: slugEdited ? prev.slug : slugify(next),
      }
    })
    setDirty(true)
  }

  const handleSlugChange = (slug: string) => {
    setSlugEdited(true)
    set('slug', slugify(slug))
  }

  const selectCategory = (categoryId: string) => {
    set('categoryId', categoryId)
    const cat = categories.find((row) => row.id === categoryId)
    const jhinge = collections.find((row) => isJhingephoolCollectionSlug(row.slug))
    const saree = cat && (isSareeCategorySlug(cat.slug) || isSareeCategorySlug(cat.name))
    if (jhinge && form.collectionId === jhinge.id && !saree) {
      set('collectionId', '')
      toastWarn('ঝিঙেফুল is saree-only — collection cleared.')
    }
  }

  const handleDepartmentChange = (deptId: string) => {
    setDepartmentId(deptId)
    setSubDepartmentId('')
    set('categoryId', '')
  }

  const handleSubcategoryChange = (categoryId: string) => {
    if (!categoryId) {
      setSubDepartmentId('')
      set('categoryId', '')
      return
    }
    const children = categoryPicker.childrenOf(categoryId)
    if (children.length > 0) {
      // Open the next level but keep this one selected — clearing it left the
      // product with no category at all if the operator stopped here.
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

  const appendBanglaPhrase = (phrase: string) => {
    setForm((prev) => ({
      ...prev,
      descriptionBn: prev.descriptionBn.trim() ? `${prev.descriptionBn.trim()}\n\n${phrase}` : phrase,
    }))
    setDirty(true)
  }

  const applyDescriptionDraft = async () => {
    const categoryName = categories.find((c) => c.id === form.categoryId)?.name ?? ''
    const full = buildDescriptionDraft({
      name: form.name,
      notes: form.descriptionNotes,
      fabric: form.fabricContent,
      fit: form.fitType,
      occasion: form.occasion,
      category: categoryName,
    })
    const { en, bn } = splitBilingualDescription(full)
    // Never silently wipe copy the owner already wrote on a live product.
    const hasExisting = Boolean(form.descriptionEn.trim() || form.descriptionBn.trim())
    if (
      hasExisting &&
      !(await confirm({
        title: 'Replace the current description?',
        subtitle: 'The English and Bangla copy on this product is overwritten by a fresh draft.',
        confirmLabel: 'Replace description',
        danger: true,
      }))
    ) {
      return
    }
    setForm((prev) => ({
      ...prev,
      descriptionEn: en || prev.descriptionEn,
      descriptionBn: bn || prev.descriptionBn,
    }))
    setDirty(true)
    toastOk('Description draft ready — review, then Save', 'desc-draft-edit')
  }

  const applyBanglaPolish = () => {
    if (!form.name.trim() && !form.descriptionBn.trim()) {
      toastFail('Product name বা কিছু বাংলা লিখুন।')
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
    toastOk('বাংলা বিবরণ polished', 'bn-polish-edit')
  }

  const handleGenerateDescription = useCallback(async () => {
    if (!form.name.trim()) { toastFail('Enter product name first.'); return }
    setAiLoading(true)
    try {
      const job = await generateAIProduct({
        productName: form.name,
        // What the operator wrote is the brief. Without it the model had only a
        // name to go on and filled the rest in with invented copy.
        ...(form.descriptionEn.trim() ? { description: form.descriptionEn.trim() } : {}),
        ...(form.descriptionBn.trim() ? { descriptionBn: form.descriptionBn.trim() } : {}),
        ...(form.nameBn.trim() ? { nameBn: form.nameBn.trim() } : {}),
        fabric: form.fabricContent,
        category: categories.find((c) => c.id === form.categoryId)?.name ?? '',
        price: form.basePrice,
        occasion: form.occasion,
      }, 'admin') as { status?: string; errorMsg?: string | null; outputData?: Record<string, unknown> }
      if (isAiJobFailed(job)) {
        toastFail(job.errorMsg ?? 'AI generation failed. Add API key in AI Command Brain.', 'ai-desc-fail')
        return
      }
      const parsed = parseAiProductOutput(job.outputData ?? {})
      const en = parsed.description ?? parsed.longDescription
      const bn = parsed.descriptionBn as string | undefined
      if (en || bn) {
        setForm((prev) => ({
          ...prev,
          ...(en ? { descriptionEn: en as string } : {}),
          ...(bn ? { descriptionBn: bn } : {}),
        }))
        setDirty(true)
        toastOk('AI description generated', 'ai-desc-ok')
      } else {
        toastFail('AI returned no description. Check API key in Command Brain.', 'ai-desc-empty')
      }
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'AI generation failed. Add key in /dashboard/ai-agent', 'ai-desc-fail')
    } finally {
      setAiLoading(false)
    }
    // The description fields are read inside, so they have to be dependencies —
    // without them the callback keeps the copy from the render it was created
    // in and sends whatever was typed a moment ago instead of what is on screen.
  }, [
    form.name,
    form.nameBn,
    form.descriptionEn,
    form.descriptionBn,
    form.fabricContent,
    form.categoryId,
    form.basePrice,
    form.occasion,
    categories,
  ])

  const handleFillAllWithAI = useCallback(async () => {
    if (!form.name.trim()) { toastFail('Enter product name first.'); return }
    setFillAllLoading(true)
    try {
      const job = await generateAIProduct({
        productName: form.name,
        ...(form.descriptionEn.trim() ? { description: form.descriptionEn.trim() } : {}),
        ...(form.descriptionBn.trim() ? { descriptionBn: form.descriptionBn.trim() } : {}),
        ...(form.nameBn.trim() ? { nameBn: form.nameBn.trim() } : {}),
        fabric: form.fabricContent,
        category: categories.find((c) => c.id === form.categoryId)?.name ?? '',
        price: form.basePrice,
        occasion: form.occasion,
        fillSeo: true,
      }, 'admin') as { status?: string; errorMsg?: string | null; outputData?: Record<string, unknown> }
      if (isAiJobFailed(job)) {
        toastFail(job.errorMsg ?? 'AI fill failed. Add API key in AI Command Brain.', 'ai-fill-fail')
        return
      }
      const out = parseAiProductOutput(job.outputData ?? {})
      const en = out.description ?? out.longDescription
      const bn = out.descriptionBn as string | undefined
      const nameBn = out.nameBn as string | undefined
      const tags = Array.isArray(out.tags) ? (out.tags as string[]).join(', ') : undefined
      setForm((prev) => ({
        ...prev,
        descriptionEn: (en as string) || prev.descriptionEn,
        descriptionBn: bn || prev.descriptionBn,
        nameBn: nameBn || prev.nameBn,
        metaTitle: out.metaTitle ?? (prev.metaTitle || `${prev.name} | SPLARO Bangladesh`).slice(0, 60),
        metaDescription: out.metaDescription ?? prev.metaDescription,
        slug: prev.slug || slugify(prev.name),
        tags: prev.tags.trim() || tags || prev.tags,
        fabricContent: out.fabric ?? prev.fabricContent,
        season: out.season ?? prev.season,
        occasion: out.occasion ?? prev.occasion,
        careInstructions: prev.careInstructions.trim() || (out.careInstructions as string) || prev.careInstructions,
      }))
      setDirty(true)
      toastOk('AI filled product fields', 'ai-fill-ok')
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'AI fill failed. Add key in /dashboard/ai-agent', 'ai-fill-fail')
    } finally {
      setFillAllLoading(false)
    }
  }, [form.name, form.nameBn, form.descriptionEn, form.descriptionBn, form.fabricContent, form.categoryId, form.basePrice, form.occasion, categories])

  const handleGenerateQr = useCallback(async () => {
    setQrGenerating(true)
    try {
      const res = await fetchProductQR(productId)
      setQrPreviewUrl(res.qr)
      setForm((prev) => ({ ...prev, qrCode: res.qr }))
      setDirty(true)
      toastOk('QR generated — click Save to persist.', 'qr-gen-ok')
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'QR generation failed.', 'qr-gen-fail')
    } finally {
      setQrGenerating(false)
    }
  }, [productId])

  const handleGenerateBarcode = useCallback(async () => {
    setBarcodeGenerating(true)
    try {
      const res = await fetchProductBarcode(productId)
      setBarcodePreviewUrl(res.barcode)
      setForm((prev) => ({ ...prev, barcode: res.barcode }))
      setDirty(true)
      toastOk('Barcode generated — click Save to persist.', 'barcode-gen-ok')
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'Barcode generation failed.', 'barcode-gen-fail')
    } finally {
      setBarcodeGenerating(false)
    }
  }, [productId])

  const handleSave = async () => {
    if (!canEditProducts) {
      toastFail('আপনার রোল অনুযায়ী পণ্য এডিট করার অনুমতি নেই (Permission denied)')
      return
    }
    if (!form.name.trim()) {
      locateAndFocusFormError('pe-basics', 'প্রোডাক্টের নাম লিখুন — Title ফিল্ডটি পূরণ করুন।')
      return
    }
    const { sellingPrice, compareAt } = resolveSellingPrices(form.basePrice, form.compareAtPrice)
    if (!sellingPrice || sellingPrice <= 0) {
      locateAndFocusFormError('pe-basics', 'সঠিক বিক্রয় মূল্য দিন — Regular price ৳ ০ এর বেশি হতে হবে।')
      return
    }
    if (!form.categoryId) {
      locateAndFocusFormError('pe-menu', 'ক্যাটাগরি সিলেক্ট করুন — পণ্যটির ক্যাটাগরি আবশ্যক।')
      return
    }
    setSaving(true)
    try {
      // Variant rows (stock, price, SKU) live in their own drafts — flush them
      // here so one Save covers what the operator actually edited on screen.
      const savedVariants = variantUnsaved > 0 && saveVariantsRef.current !== null
      if (savedVariants) {
        await saveVariantsRef.current!()
        // Variant rows report their own result; skip a no-op product PATCH.
        if (!dirty) return
      }
      const tags = parseTagsInput(form.tags)
      const costPrice = form.costPrice.trim() ? Number(form.costPrice) : undefined
      const payload = {
        id: productId,
        name: form.name.trim(),
        slug: form.slug,
        ...(form.nameBn.trim() ? { nameBn: form.nameBn.trim() } : {}),
        shortDescription: form.shortDescription.trim(),
        description: filterToScript(descriptionEn, 'en'),
        // Sent even when empty so clearing the box actually clears it.
        descriptionBn,
        basePrice: sellingPrice,
        compareAtPrice: compareAt ?? null,
        ...(costPrice && costPrice > 0 ? { costPrice } : {}),
        ...(form.sku.trim() ? { sku: form.sku.trim() } : {}),
        lowStockThreshold: Number(form.lowStockThreshold) || 5,
        tags,
        weavingType: form.weavingType,
        collectionId: form.collectionId || '',
        brandId: form.brandId || null,
        categoryId: form.categoryId,
        fabricContent: form.fabricContent,
        fitType: mergeFitAndProductType(form.productType, form.fitType),
        occasion: form.occasion,
        careInstructions: form.careInstructions,
        season: form.season,
        metaTitle: form.metaTitle,
        metaDescription: form.metaDescription,
        isPublished: form.isPublished,
        isHidden: form.isHidden,
        status: form.status,
        isFeatured: form.isFeatured,
        isNewArrival: form.isNewArrival,
        isBestSeller: form.isBestSeller,
        weight: form.weight.trim() ? Number(form.weight) : null,
        badge: form.badge.trim() || null,
        rmCode: form.rmCode.trim() || null,
        publishAt: form.publishAt ? new Date(form.publishAt).toISOString() : null,
        imageUrls: form.imageUrls,
        videoUrl: form.videoUrl.trim(),
      }
      const ok = await confirmProductSaved(
        productId,
        {
          name: form.name.trim(),
          basePrice: sellingPrice,
          isPublished: form.isPublished,
          categoryId: form.categoryId,
          status: form.status,
        },
        () => updateProduct.mutateAsync(payload),
      )
      if (ok) setDirty(false)
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'Update failed.')
    } finally {
      setSaving(false)
    }
  }

  const hasUnsaved = hasUnsavedProductWork({ dirty, variantUnsaved })

  // `handleSave` is rebuilt every render; keep the latest in a ref so the page
  // head and the ⌘S handler can hold one stable function.
  const handleSaveRef = useRef(handleSave)
  useEffect(() => {
    handleSaveRef.current = handleSave
  })

  const runSave = useCallback(async () => {
    await handleSaveRef.current()
  }, [])

  useEffect(() => {
    onRegisterSave?.(runSave)
  }, [onRegisterSave, runSave])

  useEffect(() => {
    onUnsavedChange?.({ dirty, variantUnsaved })
  }, [dirty, variantUnsaved, onUnsavedChange])

  // A product edit holds a lot of typing — variant stock across every size, two
  // languages of copy. Closing the tab used to drop all of it without a word.
  useEffect(() => {
    if (!hasUnsaved) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 's' || !(event.metaKey || event.ctrlKey) || event.shiftKey) return
      event.preventDefault()
      if (saving || !canEditProducts) return
      void handleSaveRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [saving, canEditProducts])

  const handleArchive = async () => {
    const confirmed = await confirm({
      title: `Archive "${form.name}"?`,
      subtitle: 'The product is hidden from the storefront. Existing orders keep their items.',
      confirmLabel: 'Archive product',
      danger: true,
    })
    if (!confirmed) return
    const ok = await confirmProductArchived(productId, form.name, () => deleteProduct.mutateAsync(productId))
    if (ok) navigate(moduleHref)
  }

  const handleClone = async () => {
    if (!canCreateProducts) {
      toastFail('Your role cannot create products.')
      return
    }
    if (!product) return
    if (
      dirty &&
      !(await confirm({
        title: 'Clone the last saved version?',
        subtitle: 'This product has unsaved changes. The clone copies what is saved on the server.',
        confirmLabel: 'Clone saved version',
      }))
    ) {
      return
    }
    setCloning(true)
    try {
      const defaultStock = Number(form.defaultStock) || 0
      const payload = buildCloneProductPayload(product, { defaultStock })
      const newId = await confirmProductCreated(
        {
          name: payload.name,
          basePrice: payload.basePrice,
          isPublished: false,
          categoryId: payload.categoryId ?? '',
          status: 'DRAFT',
        },
        () => createProduct.mutateAsync(payload),
      )
      if (newId) navigate(`${moduleHref}/${newId}/edit`)
    } catch (err) {
      toastFail(err instanceof Error ? err.message : 'Could not duplicate product.')
    } finally {
      setCloning(false)
    }
  }

  if (isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '64px 0' }}>
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--violet)' }} />
        <p style={{ font: `600 13px/1.4 ${FONT}`, color: 'var(--ink-3)' }}>Loading product…</p>
      </div>
    )
  }

  if (isError || !product) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: '64px 0' }}>
        <AlertTriangle className="h-5 w-5" style={{ color: 'var(--bad)' }} />
        <p style={{ font: `600 13px/1.4 ${FONT}`, color: 'var(--ink)' }}>Product not found or failed to load.</p>
        <AdminLinkButton href={moduleHref} variant="ghost">
          Back to products
        </AdminLinkButton>
      </div>
    )
  }

  const totalStock = productStock(product)
  const lowStock = totalStock > 0 && totalStock < 10
  const storefrontUrl = form.slug.trim() ? productStorefrontUrl(form.slug) : ''
  const pathLabel =
    [
      categories.find((c) => c.id === departmentId)?.name,
      categories.find((c) => c.id === form.categoryId)?.name,
    ]
      .filter(Boolean)
      .join(' · ') || 'Pick a category'
  const pricedPreview = resolveSellingPrices(form.basePrice, form.compareAtPrice)
  const priceNum = pricedPreview.sellingPrice
  const compareNum = pricedPreview.compareAt ?? 0
  void embedded
  void appendBanglaPhrase
  void handleGenerateQr
  void handleGenerateBarcode
  void qrPreviewUrl
  void barcodePreviewUrl
  void qrGenerating
  void barcodeGenerating

  const handleCopyStorefrontUrl = async () => {
    if (!form.slug.trim()) {
      toastFail('Save a URL slug first.')
      return
    }
    if (!form.isPublished) {
      toastFail('Publish the product first — draft links do not work on the storefront.')
      return
    }
    const ok = await copyProductStorefrontUrl(form.slug)
    if (ok) toastOk('Storefront link copied')
    else toastFail('Could not copy link')
  }

  const handleOpenStorefront = () => {
    if (!form.slug.trim()) {
      toastFail('Save a URL slug first.')
      return
    }
    if (!form.isPublished) {
      toastFail('Publish first to view on the live storefront.')
      return
    }
    window.open(storefrontUrl, '_blank', 'noopener,noreferrer')
  }

  const costNum = Number(form.costPrice) || 0
  const margin = priceNum - costNum
  const marginPct = priceNum > 0 ? Math.round((margin / priceNum) * 100) : 0
  const showSeoFields = seoEditing || !(form.metaTitle.trim() || form.name.trim())
  const viewCount = product?.viewCount ?? 0
  const bagCount = product?.bagCount ?? 0
  const bagRate = viewCount > 0 ? `${Math.min(100, Math.round((bagCount / viewCount) * 100))}%` : '0%'

  return (
    <div className="dc-product-create product-edit-page--dc" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {!canEditProducts ? (
        <div className="dc-pe-notice" role="status">
          View only — your role can browse this product but cannot save changes.
        </div>
      ) : null}

      <div className="dc-product-create__layout">
        <div className="dc-product-create__main">
          {/* Shopify order: Title & description → Media → Category → Price →
              Inventory → Variants → Search engine listing. */}
          <DcSectionCard id="pe-basics" num="01" title="Title & description" headless>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                gap: 12,
              }}
            >
              <DcField
                label="Title"
                hint={scriptWarning(form.name, 'en') ?? undefined}
                tone={scriptWarning(form.name, 'en') ? 'warn' : undefined}
              >
                <DcInput id="pe-field-name" value={form.name} onChange={(e) => handleNameChange(e.target.value)} />
              </DcField>
              <DcField
                label={BN_COPY.titleLabel}
                hint={scriptWarning(form.nameBn, 'bn') ?? undefined}
                tone={scriptWarning(form.nameBn, 'bn') ? 'warn' : undefined}
              >
                <DcInput
                  value={form.nameBn}
                  placeholder={BN_COPY.titlePlaceholder}
                  onChange={(e) => set('nameBn', gateScript(form.nameBn, e.target.value, 'bn'))}
                />
              </DcField>
            </div>

            <div
              className={`dc-pform-field${
                (descLang === 'en' ? scriptWarning(form.descriptionEn, 'en') : scriptWarning(form.descriptionBn, 'bn'))
                  ? ' dc-pform-field--warn'
                  : ''
              }`}
              style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}
            >
              <label
                className="dc-pform-label dc-magic-label"
                htmlFor={descLang === 'en' ? 'pe-field-description' : 'pe-field-description-bn'}
              >
                Description
              </label>
              <div className="dc-magic-editor" data-busy={aiLoading ? 'true' : 'false'}>
                <div className="dc-magic-editor__bar">
                  <button
                    type="button"
                    className="dc-magic-trigger"
                    disabled={aiLoading || fillAllLoading || !canEditProducts}
                    onClick={() => void handleGenerateDescription()}
                  >
                    {aiLoading ? <span className="dc-magic-spinner" aria-hidden /> : <DcIcon name="icon-sparkles" size={15} />}
                    <span>
                      {aiLoading
                        ? 'Writing…'
                        : form.descriptionEn.trim() || form.descriptionBn.trim()
                          ? 'Improve with AI'
                          : 'Write with AI'}
                    </span>
                  </button>
                  <span className="dc-magic-editor__tools">
                    {descLang === 'bn' ? (
                      <button type="button" className="dc-magic-btn dc-magic-btn--plain" onClick={applyBanglaPolish}>
                        {BN_COPY.polishButton}
                      </button>
                    ) : null}
                    <span className="dc-magic-langs" role="tablist" aria-label="Description language">
                      {(
                        [
                          { id: 'en' as const, label: 'English', filled: Boolean(form.descriptionEn.trim()) },
                          { id: 'bn' as const, label: 'বাংলা', filled: Boolean(form.descriptionBn.trim()) },
                        ]
                      ).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          role="tab"
                          aria-selected={descLang === l.id}
                          className="dc-magic-lang"
                          onClick={() => setDescLang(l.id)}
                          title={l.filled ? `${l.label} written` : `${l.label} empty`}
                        >
                          {l.label}
                          <span className="dc-magic-lang__dot" data-filled={l.filled ? 'true' : 'false'} aria-hidden />
                        </button>
                      ))}
                    </span>
                  </span>
                </div>
                <div className="dc-magic-editor__body">
                  {/* Both stay mounted so switching language never loses text. */}
                  <DcTextarea
                    id="pe-field-description"
                    rows={6}
                    hidden={descLang !== 'en'}
                    value={form.descriptionEn}
                    onChange={(e) => set('descriptionEn', gateScript(form.descriptionEn, e.target.value, 'en'))}
                    placeholder={EN_COPY.descriptionPlaceholder}
                  />
                  <DcTextarea
                    id="pe-field-description-bn"
                    rows={6}
                    hidden={descLang !== 'bn'}
                    lang="bn"
                    value={form.descriptionBn}
                    onChange={(e) => set('descriptionBn', gateScript(form.descriptionBn, e.target.value, 'bn'))}
                    placeholder={BN_COPY.descriptionPlaceholder}
                  />
                </div>
              </div>
              {(descLang === 'en' ? scriptWarning(form.descriptionEn, 'en') : scriptWarning(form.descriptionBn, 'bn')) ? (
                <span className="dc-magic-warning">
                  {descLang === 'en' ? scriptWarning(form.descriptionEn, 'en') : scriptWarning(form.descriptionBn, 'bn')}
                </span>
              ) : null}
            </div>
          </DcSectionCard>

          <DcSectionCard
            id="pe-media"
            num="02"
            title="Media"
            badge={<DcPill>{`${form.imageUrls.filter(Boolean).length} of 6`}</DcPill>}
          >
            <DcProductMediaSlots
              imageUrls={form.imageUrls}
              videoUrl={form.videoUrl}
              altText={mediaAlt}
              onImageUrlsChange={(urls) => {
                setForm((prev) => ({ ...prev, imageUrls: urls }))
                setDirty(true)
              }}
              onVideoUrlChange={(url) => {
                setForm((prev) => ({ ...prev, videoUrl: url }))
                setDirty(true)
              }}
              onAltChange={setMediaAlt}
              disabled={!canEditProducts}
              uploadFolder={mediaUploadFolder}
              excludeUrls={form.imageUrls}
              productId={productId}
              {...(form.categoryId ? { categoryId: form.categoryId } : {})}
              {...(selectedCategory?.name ? { categoryName: selectedCategory.name } : {})}
              {...(selectedCategory?.image !== undefined
                ? { categoryImage: selectedCategory.image }
                : {})}
              onSetHomepageImage={setHomepageTile}
              homepageBusy={homepageBusy}
            />
          </DcSectionCard>

          <DcSectionCard id="pe-menu" num="03" title="Category" badge={<DcPill>{pathLabel}</DcPill>}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              <span className="dc-pform-label">Menu</span>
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
              <span className="dc-pform-label">
                Category{departmentId ? ` in ${categories.find((c) => c.id === departmentId)?.name ?? ''}` : ''}
              </span>
              {!departmentId ? (
                <span className="dc-pform-note">Choose a menu above to see categories here.</span>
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
                  {subcategories.length === 0 ? (
                    <span className="dc-pform-note">No categories under this menu yet.</span>
                  ) : null}
                </div>
              )}
              {subDepartments.length > 0 ? (
                <>
                  <span className="dc-pform-label" style={{ paddingTop: 4 }}>
                    Type in {categories.find((c) => c.id === subDepartmentId)?.name ?? ''}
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
            </div>
          </DcSectionCard>

          <DcSectionCard id="pe-details" num="04" title="Product details">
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

          <DcSectionCard id="pe-pricing" num="05" title="Price">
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
                hint={priceNum > 0 && costNum > 0 && margin < 0 ? 'Cost is above the selling price.' : undefined}
                tone={priceNum > 0 && costNum > 0 && margin < 0 ? 'warn' : undefined}
              >
                <DcInput readOnly tabIndex={-1} value={priceNum > 0 && costNum > 0 ? formatTaka(margin) : '—'} />
              </DcField>
              <DcField label="Margin">
                <DcInput readOnly tabIndex={-1} value={priceNum > 0 && costNum > 0 ? `${marginPct}%` : '—'} />
              </DcField>
            </div>
          </DcSectionCard>

          <DcSectionCard id="pe-inventory" num="06" title="Inventory & shipping">
            <span className="dc-pform-note">Stock, SKU and barcode are set per size in Variants below.</span>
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
            {totalStock > 0 ? (
              <div className="dc-pe-stockout">
                <span className="dc-pform-note">
                  {totalStock} in stock across {product.variants?.length ?? 0} variant
                  {(product.variants?.length ?? 0) === 1 ? '' : 's'}
                  {lowStock ? ' — running low' : ''}.
                </span>
                <button
                  type="button"
                  className="dc-btn"
                  disabled={!canEditProducts || zeroingProduct}
                  onClick={() => void handleZeroProductStock()}
                >
                  {zeroingProduct ? 'স্টক ০ হচ্ছে…' : 'দোকানে স্টক শেষ? (স্টক ০ করুন)'}
                </button>
              </div>
            ) : null}
          </DcSectionCard>

          <DcSectionCard
            id="pe-variants"
            num="07"
            title="Variants"
            badge={lowStock ? <DcPill>Low stock</DcPill> : <DcPill>{`${product.variants?.length ?? 0} variants`}</DcPill>}
          >
            <ProductVariantManager
              productId={productId}
              variants={product.variants ?? []}
              productImages={form.imageUrls}
              productName={form.name || product.name}
              productMainPrice={form.basePrice}
              productSalePrice={form.compareAtPrice}
              onUnsavedChange={handleVariantUnsaved}
              {...(departmentHint ? { departmentHint } : {})}
            />
          </DcSectionCard>

          <DcSectionCard
            id="pe-seo"
            num="08"
            title="Search engine listing"
            badge={
              <button
                type="button"
                className="dc-seo-edit"
                aria-expanded={showSeoFields}
                aria-controls="pe-seo-fields"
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
                <span className="dc-seo-preview__url">splaro.co › products › {form.slug || '…'}</span>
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
            {showSeoFields ? (
              <div id="pe-seo-fields" className="dc-seo-fields">
                <DcField label="Page title">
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
                      className="dc-pe-count"
                      data-tone={
                        form.metaDescription.length > 155
                          ? 'bad'
                          : form.metaDescription.length > 140
                            ? 'warn'
                            : undefined
                      }
                    >
                      {form.metaDescription.length} / 155
                    </span>
                  </div>
                </DcField>
                <DcField label="URL handle" hint="Changing it breaks old links." tone="warn">
                  <div className="dc-pe-handle">
                    <span className="dc-pe-handle__prefix">/products/</span>
                    <DcInput
                      value={form.slug}
                      onChange={(e) => handleSlugChange(e.target.value)}
                      style={{ border: 0, borderRadius: 0, background: 'transparent' }}
                    />
                  </div>
                </DcField>
              </div>
            ) : null}
          </DcSectionCard>

          {/* Issued by SPLARO and permanent — shown so a label can be matched
              back to the product, never rewritten here. */}
          <DcSectionCard id="pe-identifiers" num="09" title="System identifiers" defaultOpen={false}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
              <DcField label="Product code" hint="Permanent · click to copy">
                <DcInput
                  readOnly
                  value={product?.productCode ?? '—'}
                  title={product?.productCode ? 'Click to copy the product code' : undefined}
                  onClick={() => {
                    const code = product?.productCode?.trim()
                    if (!code) return
                    void navigator.clipboard.writeText(code).then(
                      () => toastOk('Product code copied'),
                      () => toastFail('Could not copy the product code.'),
                    )
                  }}
                  style={{ cursor: product?.productCode ? 'pointer' : 'default' }}
                />
              </DcField>
              <DcField label="Category code" hint="Frozen into this product's SKUs">
                <DcInput readOnly value={product?.skuCategoryCode ?? '—'} />
              </DcField>
              <DcField label="Style serial">
                <DcInput
                  readOnly
                  value={product?.skuModelNumber ? String(product.skuModelNumber).padStart(4, '0') : '—'}
                />
              </DcField>
              <DcField label="Parent SKU" hint="Older free-text field">
                <DcInput value={form.sku} onChange={(e) => set('sku', e.target.value)} />
              </DcField>
            </div>
          </DcSectionCard>

          <DcSectionCard id="pe-versions" num="10" title="Version history" defaultOpen={false}>
            {versions.length === 0 ? (
              <span className="dc-pform-note">No saved versions yet — save once to create the first snapshot.</span>
            ) : (
              <div className="dc-pe-versions">
                {versions.map((v) => (
                  <div key={v.id} className="dc-pe-version">
                    <span className="dc-pe-version__text">
                      <span className="dc-pe-version__title">
                        Version {v.version} · {v.changedBy}
                      </span>
                      <span className="dc-pe-version__sub">
                        {new Date(v.createdAt).toLocaleString()}
                        {v.changeNote ? ` · ${v.changeNote}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="dc-btn"
                      disabled={restoreVersion.isPending}
                      onClick={() => {
                        void (async () => {
                          if (
                            !(await confirm({
                              title: `Restore product to v${v.version}?`,
                              subtitle:
                                'Catalog fields, pricing, SEO, codes and visibility revert to that snapshot. Variants and images are unchanged.',
                              confirmLabel: `Restore v${v.version}`,
                              danger: true,
                            }))
                          ) {
                            return
                          }
                          const ok = await confirmProductRestored(productId, () =>
                            restoreVersion.mutateAsync({
                              productId,
                              versionId: v.id,
                              restoredBy: adminSession?.email ?? adminSession?.name ?? 'admin',
                            }),
                          )
                          if (ok) void refetch()
                        })()
                      }}
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </DcSectionCard>

          {/* Shopify keeps Archive at the foot of the page and Save on the right. */}
          <div className="dc-pe-savebar" data-dirty={dirty || variantUnsaved > 0 ? 'true' : 'false'}>
            {canDeleteProducts ? (
              <button
                type="button"
                className="dc-btn dc-pe-savebar__danger"
                disabled={deleteProduct.isPending}
                onClick={() => void handleArchive()}
                title="Hides the product from the storefront"
              >
                {deleteProduct.isPending ? 'Archiving…' : 'Archive product'}
              </button>
            ) : null}
            <span className="dc-pe-savebar__state">{productUnsavedLabel({ dirty, variantUnsaved })}</span>
            <button
              type="button"
              className="dc-btn"
              disabled={!canCreateProducts || cloning || saving}
              onClick={() => void handleClone()}
              title="Duplicate as a new draft (same cut, new colour drop)"
            >
              <DcIcon name="icon-copy" size={14} />
              {cloning ? 'Duplicating…' : 'Duplicate'}
            </button>
            <button
              type="button"
              className="dc-btn dc-btn--primary"
              data-dc-publish-primary="1"
              disabled={!canEditProducts || saving}
              onClick={() => void handleSave()}
              title={canEditProducts ? 'Save (⌘S / Ctrl+S)' : 'Your role cannot edit products'}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>

        <aside className="dc-product-create__side" aria-label="Status and organization">
          <DcSectionCard id="pe-publish" num="11" title="Status">
            <div className="dc-status-list" role="radiogroup" aria-label="Product status">
              {(
                [
                  { key: 'DRAFT' as const, label: 'Draft', sub: 'Hidden from the shop', icon: 'icon-file-pen' },
                  { key: 'PUBLISHED' as const, label: 'Active', sub: 'Live on splaro.co', icon: 'icon-globe' },
                ] as const
              ).map((st) => {
                const on = st.key === 'PUBLISHED' ? form.isPublished : !form.isPublished
                return (
                  <button
                    key={st.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className="dc-status-row"
                    data-on={on ? 'true' : 'false'}
                    disabled={visibilityBusy !== null || !canEditProducts}
                    onClick={() => {
                      if (on) return
                      void saveVisibility({ isPublished: st.key === 'PUBLISHED' })
                    }}
                  >
                    <DcIcon name={st.icon} size={16} />
                    <span className="dc-status-row__text">
                      <span className="dc-status-row__label">{st.label}</span>
                      <span className="dc-status-row__sub">
                        {visibilityBusy === 'live' && !on ? 'Saving…' : st.sub}
                      </span>
                    </span>
                    <span className="dc-status-row__dot" aria-hidden />
                  </button>
                )
              })}
            </div>
            <div className="dc-status-channel">
              <DcIcon name="icon-store" size={15} />
              <span>Online store</span>
              <span className="dc-status-channel__state" data-live={form.isPublished ? 'true' : 'false'}>
                {form.isPublished ? 'Live' : 'Not live'}
              </span>
            </div>
            <div className="dc-pe-links">
              <button type="button" className="dc-btn" onClick={() => void handleCopyStorefrontUrl()}>
                <DcIcon name="icon-copy" size={14} />
                Copy link
              </button>
              <button type="button" className="dc-btn" onClick={handleOpenStorefront} disabled={!form.isPublished}>
                <DcIcon name="icon-external-link" size={14} />
                View
              </button>
            </div>
            <div className="dc-status-flags">
              {(
                [
                  { key: 'isFeatured' as const, label: 'Featured' },
                  { key: 'isNewArrival' as const, label: 'New arrival' },
                  { key: 'isBestSeller' as const, label: 'Best seller' },
                ] as const
              ).map(({ key, label }) => (
                <AdminSwitchRow
                  key={key}
                  label={label}
                  checked={form[key]}
                  disabled={visibilityBusy !== null || !canEditProducts}
                  onChange={() => void saveVisibility({ [key]: !form[key] })}
                />
              ))}
            </div>
            <span className="dc-status-note">Status and these switches save straight away.</span>
          </DcSectionCard>

          <DcSectionCard id="pe-insights" num="12" title="Insights" badge={<DcPill>Admin only</DcPill>}>
            <div className="dc-pe-insights">
              <span className="dc-pe-insight">
                <span className="dc-pe-insight__label">Views</span>
                <span className="dc-pe-insight__value">{viewCount}</span>
              </span>
              <span className="dc-pe-insight">
                <span className="dc-pe-insight__label">In bag</span>
                <span className="dc-pe-insight__value">{bagCount}</span>
              </span>
              <span className="dc-pe-insight">
                <span className="dc-pe-insight__label">Bag rate</span>
                <span className="dc-pe-insight__value">{bagRate}</span>
              </span>
            </div>
            <span className="dc-pform-note">Unique visitor views and items placed in bags. Customers never see this.</span>
          </DcSectionCard>

          <DcSectionCard id="pe-ai" num="13" title="AI assistant">
            <span className="dc-pform-note">Fills the description, Bangla copy, tags and SEO from what is on this page. Nothing saves until you press Save.</span>
            <div className="dc-pe-ai-actions">
              <button
                type="button"
                className="dc-magic-btn dc-magic-btn--magic"
                onClick={() => void handleFillAllWithAI()}
                disabled={fillAllLoading || aiLoading || !canEditProducts}
              >
                {fillAllLoading ? <span className="dc-magic-spinner" aria-hidden /> : <DcIcon name="icon-sparkles" size={14} />}
                {fillAllLoading ? 'Filling…' : 'Fill all fields'}
              </button>
              <button
                type="button"
                className="dc-magic-btn dc-magic-btn--plain"
                onClick={() => void applyDescriptionDraft()}
              >
                Write a draft without AI
              </button>
            </div>
          </DcSectionCard>

          <DcSectionCard id="pe-org" num="14" title="Product organization">
            <DcField label="Category">
              <DcInput readOnly tabIndex={-1} value={pathLabel} />
            </DcField>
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
            <BrandSelectChips brands={brands} brandId={form.brandId} onBrandId={(id) => set('brandId', id)} />
            <DcField label="Tags" hint="Comma separated. Tags feed shop filters, not the menu.">
              <DcInput value={form.tags} onChange={(e) => set('tags', e.target.value)} />
            </DcField>
          </DcSectionCard>

          <div className="dc-product-create__preview">
            <DcStorefrontPreview
              title={form.name.trim() || 'Untitled product'}
              priceLabel={priceNum > 0 ? formatTaka(priceNum) : '৳ —'}
              {...(compareNum > priceNum ? { compareLabel: formatTaka(compareNum) } : {})}
              {...(pathLabel !== 'Pick a category' ? { dept: pathLabel } : {})}
              {...(form.imageUrls[0] ? { imageUrl: form.imageUrls[0] } : {})}
              colors={[]}
              meta={`${product.variants?.length ?? 0} variants · ${totalStock} in stock`}
            />
          </div>
        </aside>
      </div>
      {confirmDialog}
    </div>
  )
}
