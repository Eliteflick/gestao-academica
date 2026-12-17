import '@fontsource-variable/source-sans-3'
import '@fontsource-variable/fraunces'
import './landing.css'

// endereços antigos do sistema (e links de recuperação) continuam funcionando
if (location.hash.startsWith('#/') || /[?&#](code|access_token|type=recovery)/.test(location.search + location.hash))
  location.replace('./sistema/' + location.search + location.hash)

const $ = <T extends Element>(s: string) => document.querySelector<T>(s)!
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

const burger = $<HTMLButtonElement>('.burger'), menu = $<HTMLElement>('#menu')
const openMenu = (v: boolean) => { menu.classList.toggle('open', v); burger.setAttribute('aria-expanded', String(v)) }
burger.addEventListener('click', () => openMenu(!menu.classList.contains('open')))
menu.addEventListener('click', () => openMenu(false))

const hero = $<HTMLElement>('.hero'), track = $<HTMLElement>('.track'), dots = $<HTMLElement>('.dots')
const total = track.children.length
const current = () => Math.round(track.scrollLeft / track.clientWidth)
const go = (i: number) => track.scrollTo({ left: ((i + total) % total) * track.clientWidth, behavior: calm ? 'auto' : 'smooth' })
for (let i = 0; i < total; i++) {
  const b = document.createElement('button'); b.setAttribute('aria-label', `Ir para o destaque ${i + 1}`)
  b.addEventListener('click', () => go(i)); dots.append(b)
}
const mark = () => [...dots.children].forEach((d, i) => d.setAttribute('aria-current', String(i === current())))
track.addEventListener('scroll', mark, { passive: true }); mark()
$('.prev').addEventListener('click', () => go(current() - 1))
$('.next').addEventListener('click', () => go(current() + 1))
if (!calm) setInterval(() => { if (!hero.matches(':hover, :focus-within') && !document.hidden) go(current() + 1) }, 6000)

document.querySelectorAll<HTMLButtonElement>('.nav2').forEach(b => b.addEventListener('click', () => {
  const row = document.getElementById(b.dataset.row!)!
  row.scrollBy({ left: Number(b.dataset.dir) * row.clientWidth * 0.9, behavior: calm ? 'auto' : 'smooth' })
}))
