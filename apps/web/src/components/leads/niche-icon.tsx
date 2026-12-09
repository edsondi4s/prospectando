import { createElement } from "react"
import {
  Apple, Axe, Bed, BedDouble, Beef, Beer, Brain, BriefcaseMedical, CakeSlice, Calculator, Car, Coffee, Croissant, Droplets, Dumbbell,
  Fish, Flower2, Footprints, Gem, Glasses, GraduationCap, Hammer, HeartPulse, IceCreamCone, KeyRound, Languages, type LucideIcon,
  PawPrint, PenTool, Pill, Pizza, Printer, Ruler, Sandwich, Scale, Scissors, Shirt, ShoppingCart, ShowerHead, Smartphone, Sofa,
  Sparkles, Stethoscope, Store, Toothbrush, UtensilsCrossed, WashingMachine, Wrench, Zap,
} from "lucide-react"

/** Ícone por nicho do catálogo de prospecção (texto normalizado, sem acentos). */
const ICONS: [RegExp, LucideIcon][] = [
  [/odonto|dentist/, Toothbrush],
  [/veterin/, BriefcaseMedical],
  [/pet/, PawPrint],
  [/padaria|panific/, Croissant],
  [/confeitaria|doce|bolo/, CakeSlice],
  [/pizza/, Pizza],
  [/hamburg|lanchonete|lanche/, Sandwich],
  [/japon|sushi/, Fish],
  [/restaurante/, UtensilsCrossed],
  [/cafe/, Coffee],
  [/\bbar\b|boteco|pub/, Beer],
  [/sorvet|acai/, IceCreamCone],
  [/acougue|carne/, Beef],
  [/hortifruti/, Apple],
  [/mercado/, ShoppingCart],
  [/academia|crossfit|pilates/, Dumbbell],
  [/barbearia|salao|cabele/, Scissors],
  [/estetica|tatuagem|tattoo/, Sparkles],
  [/fisioterap/, HeartPulse],
  [/psicolog|terap/, Brain],
  [/clinica|medic|consultorio/, Stethoscope],
  [/farmacia|drogaria/, Pill],
  [/otica/, Glasses],
  [/autopeca|oficina|mecanic/, Wrench],
  [/lava/, Droplets],
  [/autoescola/, Car],
  [/hotel/, BedDouble],
  [/pousada|hostel/, Bed],
  [/imobiliaria|imove/, KeyRound],
  [/advoca|advogad/, Scale],
  [/contab/, Calculator],
  [/arquitet/, Ruler],
  [/idioma|ingles/, Languages],
  [/escola|colegio/, GraduationCap],
  [/flor/, Flower2],
  [/papelaria/, PenTool],
  [/grafica/, Printer],
  [/roupa|moda|boutique/, Shirt],
  [/calcad|sapat/, Footprints],
  [/joalheria|joia|relojoaria/, Gem],
  [/move|decorac/, Sofa],
  [/construc|ferrage/, Hammer],
  [/marcenaria/, Axe],
  [/eletricista/, Zap],
  [/encanador|hidraulic/, ShowerHead],
  [/lavanderia/, WashingMachine],
  [/celular|assistencia/, Smartphone],
]

export function nicheIcon(niche: string | null): LucideIcon {
  const key = (niche ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  return ICONS.find(([re]) => re.test(key))?.[1] ?? Store
}

export function NicheIcon({ niche, className }: { niche: string | null; className?: string }) {
  return createElement(nicheIcon(niche), { "aria-hidden": true, className })
}
