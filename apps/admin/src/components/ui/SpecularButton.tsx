'use client'

import {
  useRef,
  useEffect,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useTheme } from 'next-themes'
import { Renderer, Program, Mesh, Triangle, Color } from 'ogl'
import { cn } from '@/lib/utils/cn'
import './SpecularButton.css'

const PAD = 20

const VERT = `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`

const FRAG = `#version 300 es
precision highp float;

uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uRadius;
uniform float uAngle;
uniform float uPx;
uniform vec3 uLineColor;
uniform vec3 uBaseColor;
uniform float uIntensity;
uniform float uShineSize;
uniform float uShineFade;
uniform float uThickness;
uniform float uBaseWidth;

out vec4 fragColor;

float sdRoundedRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float shapeSDF(vec2 p) { return sdRoundedRect(p, uHalfSize, uRadius); }

float gaussianLine(float d, float sigma) {
  float x = d / (sigma + 1e-6);
  float k = mix(1.0, 1.6, smoothstep(0.0, 1.5, x));
  return exp(-k * x * x);
}

void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  float d = shapeSDF(p);
  vec2 L = vec2(cos(uAngle), sin(uAngle));

  float base = (1.0 - smoothstep(0.0, uBaseWidth, abs(d))) * 0.45;

  vec2 nEll = normalize(p / (uHalfSize * uHalfSize) + 1e-6);
  float phi = acos(clamp(abs(dot(nEll, L)), 0.0, 1.0));
  float rim = 1.0 - smoothstep(uShineSize - uShineFade, uShineSize + uShineFade + 1e-4, phi);
  float line = gaussianLine(d, uThickness);
  float edgeClamp = 1.0 - smoothstep(0.5 * uPx, 3.0 * uPx, abs(d));
  float hi = line * rim * edgeClamp * uIntensity;

  vec3 col = uBaseColor * base + uLineColor * hi;
  float a = clamp(base + hi, 0.0, 1.0);
  fragColor = vec4(col, a);
}
`

/** Night — Design Monks soft violet CTA */
export const SPECULAR_DARK_PRESET = {
  tint: 'var(--admin-accent-fill)',
  tintOpacity: 0.96,
  blur: 0,
  textColor: 'var(--admin-color-white)',
  lineColor: 'var(--admin-c-f0e8ff)',
  baseColor: 'var(--admin-c-6b3fe0)',
  intensity: 1.12,
  shineSize: 12,
  shineFade: 36,
  thickness: 1.1,
  radius: 14,
} as const

/** Day — Design Monks violet CTA with soft specular rim */
export const SPECULAR_LIGHT_PRESET = {
  tint: 'var(--admin-accent-fill)',
  tintOpacity: 0.98,
  blur: 0,
  textColor: 'var(--admin-color-white)',
  lineColor: 'var(--admin-c-e8deff)',
  baseColor: 'var(--admin-foundation-primary-solid)',
  intensity: 1.08,
  shineSize: 11,
  shineFade: 38,
  thickness: 1,
  radius: 14,
} as const

export type SpecularButtonSize = 'sm' | 'md' | 'lg'
export type SpecularButtonTheme = 'auto' | 'light' | 'dark'

export interface SpecularButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children?: ReactNode
  size?: SpecularButtonSize
  radius?: number
  tint?: string
  tintOpacity?: number
  blur?: number
  textColor?: string
  lineColor?: string
  baseColor?: string
  intensity?: number
  shineSize?: number
  shineFade?: number
  thickness?: number
  speed?: number
  followMouse?: boolean
  proximity?: number
  autoAnimate?: boolean
  /** auto = follow admin day/night theme */
  theme?: SpecularButtonTheme
  className?: string
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export default function SpecularButton({
  children = 'Get Started',
  size = 'md',
  radius,
  tint,
  tintOpacity,
  blur,
  textColor,
  lineColor,
  baseColor,
  intensity,
  shineSize,
  shineFade,
  thickness,
  speed = 0.35,
  followMouse = true,
  proximity = 250,
  autoAnimate = false,
  disabled = false,
  onClick,
  className = '',
  type = 'button',
  theme = 'auto',
  ...rest
}: SpecularButtonProps) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const fxRef = useRef<HTMLSpanElement>(null)
  const { resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  // Wait for theme hydrate so day/night presets don't flash wrong fill.
  const isDark = theme === 'dark' || (theme === 'auto' && mounted && resolvedTheme === 'dark')

  const preset = isDark ? SPECULAR_DARK_PRESET : SPECULAR_LIGHT_PRESET

  const resolved = {
    radius: radius ?? preset.radius,
    tint: tint ?? preset.tint,
    tintOpacity: tintOpacity ?? preset.tintOpacity,
    blur: blur ?? preset.blur,
    textColor: textColor ?? preset.textColor,
    lineColor: lineColor ?? preset.lineColor,
    baseColor: baseColor ?? preset.baseColor,
    intensity: intensity ?? preset.intensity,
    shineSize: shineSize ?? preset.shineSize,
    shineFade: shineFade ?? preset.shineFade,
    thickness: thickness ?? preset.thickness,
    speed,
    followMouse,
    proximity,
    autoAnimate,
  }

  const propsRef = useRef(resolved)
  propsRef.current = resolved

  useEffect(() => {
    const btn = btnRef.current
    const fx = fxRef.current
    if (!btn || !fx) return
    if (prefersReducedMotion()) return

    let disposed = false
    let raf = 0
    let ro: ResizeObserver | null = null
    let io: IntersectionObserver | null = null
    let visible = true

    const onPointerMove = (e: PointerEvent) => {
      if (!visible || disposed) return
      const rect = btn.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      const dx = Math.max(rect.left - e.clientX, 0, e.clientX - rect.right)
      const dy = Math.max(rect.top - e.clientY, 0, e.clientY - rect.bottom)
      const dist = Math.hypot(dx, dy)
      if (dist === 0) {
        const nx = (e.clientX - cx) / (rect.width / 2 || 1)
        const ny = (cy - e.clientY) / (rect.height / 2 || 1)
        pointerAngle = Math.atan2(2 / rect.height, -2 / rect.width) + nx * 0.3 + ny * 0.15
      } else {
        pointerAngle = Math.atan2(cy - e.clientY, e.clientX - cx)
      }
      const t = Math.max(0, 1 - dist / Math.max(propsRef.current.proximity, 1))
      proximityT = t * t * (3 - 2 * t)
    }

    let pointerAngle: number | null = null
    let proximityT = 0
    let angle = 2.4
    let idleAngle = 2.4
    let bright = 0
    let last = performance.now()
    let canvasEl: HTMLCanvasElement | null = null
    let loseContext: (() => void) | null = null

    try {
      const dpr = window.devicePixelRatio || 1
      const renderer = new Renderer({ alpha: true, premultipliedAlpha: true, antialias: true, dpr })
      const gl = renderer.gl
      canvasEl = gl.canvas as HTMLCanvasElement
      loseContext = () => {
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      }
      gl.clearColor(0, 0, 0, 0)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

      const geometry = new Triangle(gl)
      if (geometry.attributes.uv) delete geometry.attributes.uv

      const program = new Program(gl, {
        vertex: VERT,
        fragment: FRAG,
        uniforms: {
          uCenter: { value: [0, 0] },
          uHalfSize: { value: [1, 1] },
          uRadius: { value: 0 },
          uAngle: { value: 2.4 },
          uPx: { value: dpr },
          uLineColor: { value: [1, 1, 1] },
          uBaseColor: { value: [0.32, 0.32, 0.32] },
          uIntensity: { value: 1 },
          uShineSize: { value: 0.17 },
          uShineFade: { value: 0.7 },
          uThickness: { value: 1 },
          uBaseWidth: { value: dpr },
        },
      })

      const mesh = new Mesh(gl, { geometry, program })
      fx.appendChild(canvasEl)

      const sizeRef = { w: 1, h: 1 }
      const resize = () => {
        const rect = btn.getBoundingClientRect()
        const w = rect.width
        const h = rect.height
        sizeRef.w = w
        sizeRef.h = h
        renderer.setSize(w + PAD * 2, h + PAD * 2)
        program.uniforms.uCenter.value = [(PAD + w / 2) * dpr, (PAD + h / 2) * dpr]
        program.uniforms.uHalfSize.value = [(w / 2) * dpr, (h / 2) * dpr]
      }

      ro = new ResizeObserver(resize)
      ro.observe(btn)
      resize()

      window.addEventListener('pointermove', onPointerMove, { passive: true })

      const lineC = new Color()
      const baseC = new Color()

      const update = (now: number) => {
        if (disposed) return
        raf = requestAnimationFrame(update)
        if (!visible) return

        const dt = Math.min((now - last) / 1000, 0.05)
        last = now
        const p = propsRef.current

        idleAngle += p.speed * dt
        const steer = p.followMouse && pointerAngle != null && (!p.autoAnimate || proximityT > 0)
        const targetAngle = steer && pointerAngle != null ? pointerAngle : idleAngle
        const diff = ((targetAngle - angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        angle += diff * (1 - Math.exp(-dt * 7))

        const brightTarget = p.autoAnimate ? 1 : proximityT
        bright += (brightTarget - bright) * (1 - Math.exp(-dt * 8))

        lineC.set(p.lineColor)
        baseC.set(p.baseColor)
        program.uniforms.uAngle.value = angle
        program.uniforms.uRadius.value =
          Math.min(p.radius, Math.min(sizeRef.w, sizeRef.h) / 2) * dpr
        program.uniforms.uLineColor.value = [lineC.r, lineC.g, lineC.b]
        program.uniforms.uBaseColor.value = [baseC.r, baseC.g, baseC.b]
        program.uniforms.uIntensity.value = p.intensity * bright
        program.uniforms.uShineSize.value = (p.shineSize * Math.PI) / 180
        program.uniforms.uShineFade.value = (p.shineFade * Math.PI) / 180
        program.uniforms.uThickness.value = p.thickness * dpr
        renderer.render({ scene: mesh })
      }

      raf = requestAnimationFrame(update)

      io = new IntersectionObserver(
        ([entry]) => {
          visible = Boolean(entry?.isIntersecting)
        },
        { rootMargin: '80px' },
      )
      io.observe(btn)
    } catch {
      // WebGL unavailable — CSS-only button still works
    }

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      ro?.disconnect()
      io?.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      if (canvasEl?.parentNode === fx) fx.removeChild(canvasEl)
      loseContext?.()
    }
  }, [isDark])

  const style = {
    '--sb-radius': `${resolved.radius}px`,
    '--sb-tint': resolved.tint,
    '--sb-tint-opacity': resolved.tintOpacity,
    '--sb-blur': `${resolved.blur}px`,
    '--sb-text-color': resolved.textColor,
  } as CSSProperties

  return (
    <button
      ref={btnRef}
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'specular-button',
        `specular-button--${size}`,
        isDark ? 'specular-button--theme-dark' : 'specular-button--theme-light',
        className,
      )}
      style={style}
      {...rest}
    >
      <span ref={fxRef} className="specular-button__fx" aria-hidden="true" />
      <span className="specular-button__label">{children}</span>
    </button>
  )
}
