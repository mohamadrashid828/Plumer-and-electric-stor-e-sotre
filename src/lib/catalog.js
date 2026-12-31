import {
  Lightbulb, Lamp, LampCeiling, Sun, Flashlight, Zap, Plug, PlugZap, Cable, CircuitBoard,
  ToggleRight, Power, Battery, Gauge, Waves, Droplets, ShowerHead, Bath, Container,
  Fan, AirVent, Thermometer, Wrench, Hammer, Drill, Ruler, Scissors, PaintBucket,
  Package, Boxes, Nut, Bolt, Cylinder, Hexagon, Layers, Grid3x3, Star, Store,
} from 'lucide-react'

/**
 * Icons and colours are how a cashier who cannot read finds a category.
 * The picker is deliberately small: 40 recognisable shapes beat 5000 names.
 */
export const ICONS = {
  Lightbulb, Lamp, LampCeiling, Sun, Flashlight, Zap, Plug, PlugZap, Cable, CircuitBoard,
  ToggleRight, Power, Battery, Gauge, Waves, Droplets, ShowerHead, Bath, Container,
  Fan, AirVent, Thermometer, Wrench, Hammer, Drill, Ruler, Scissors, PaintBucket,
  Package, Boxes, Nut, Bolt, Cylinder, Hexagon, Layers, Grid3x3, Star, Store,
}

export const ICON_KEYS = Object.keys(ICONS)

export const getIcon = (key) => ICONS[key] || Package

/**
 * Every colour is written out in full so Tailwind's scanner keeps the classes.
 * `solid` = selected chip, `soft` = resting chip, `dot` = stock/identity mark.
 */
export const COLORS = {
  amber:  { solid: 'bg-amber-500 text-slate-900',  soft: 'bg-amber-500/12 text-amber-300 border-amber-500/30',   dot: 'bg-amber-500',  text: 'text-amber-300',  ring: 'hover:border-amber-500/60' },
  orange: { solid: 'bg-orange-500 text-slate-900', soft: 'bg-orange-500/12 text-orange-300 border-orange-500/30', dot: 'bg-orange-500', text: 'text-orange-300', ring: 'hover:border-orange-500/60' },
  rose:   { solid: 'bg-rose-500 text-white',       soft: 'bg-rose-500/12 text-rose-300 border-rose-500/30',       dot: 'bg-rose-500',   text: 'text-rose-300',   ring: 'hover:border-rose-500/60' },
  violet: { solid: 'bg-violet-500 text-white',     soft: 'bg-violet-500/12 text-violet-300 border-violet-500/30', dot: 'bg-violet-500', text: 'text-violet-300', ring: 'hover:border-violet-500/60' },
  indigo: { solid: 'bg-indigo-500 text-white',     soft: 'bg-indigo-500/12 text-indigo-300 border-indigo-500/30', dot: 'bg-indigo-500', text: 'text-indigo-300', ring: 'hover:border-indigo-500/60' },
  sky:    { solid: 'bg-sky-500 text-slate-900',    soft: 'bg-sky-500/12 text-sky-300 border-sky-500/30',          dot: 'bg-sky-500',    text: 'text-sky-300',    ring: 'hover:border-sky-500/60' },
  cyan:   { solid: 'bg-cyan-500 text-slate-900',   soft: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30',       dot: 'bg-cyan-500',   text: 'text-cyan-300',   ring: 'hover:border-cyan-500/60' },
  teal:   { solid: 'bg-teal-500 text-slate-900',   soft: 'bg-teal-500/12 text-teal-300 border-teal-500/30',       dot: 'bg-teal-500',   text: 'text-teal-300',   ring: 'hover:border-teal-500/60' },
  emerald:{ solid: 'bg-emerald-500 text-slate-900',soft: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30', dot: 'bg-emerald-500', text: 'text-emerald-300', ring: 'hover:border-emerald-500/60' },
  lime:   { solid: 'bg-lime-500 text-slate-900',   soft: 'bg-lime-500/12 text-lime-300 border-lime-500/30',       dot: 'bg-lime-500',   text: 'text-lime-300',   ring: 'hover:border-lime-500/60' },
  pink:   { solid: 'bg-pink-500 text-white',       soft: 'bg-pink-500/12 text-pink-300 border-pink-500/30',       dot: 'bg-pink-500',   text: 'text-pink-300',   ring: 'hover:border-pink-500/60' },
  slate:  { solid: 'bg-slate-400 text-slate-900',  soft: 'bg-slate-400/12 text-slate-300 border-slate-400/30',    dot: 'bg-slate-400',  text: 'text-slate-300',  ring: 'hover:border-slate-400/60' },
}

export const COLOR_KEYS = Object.keys(COLORS)

export const getColor = (key) => COLORS[key] || COLORS.slate

/** Unknown category ids still render, so deleting a category never blanks a tile. */
export const FALLBACK_CATEGORY = { id: '', name: 'شتی تر', icon: 'Package', color: 'slate', sort: 999 }

export const findCategory = (cats, id) => cats.find((c) => c.id === id) || FALLBACK_CATEGORY
