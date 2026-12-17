"use client"

import { ArrowRight, Info, Phone, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

const CONTACTS = [
  { label: "Secrétariat Cardiologie", tel: "02 43 78 45 90" },
  { label: "Astreinte - Garde", tel: "06 79 92 44 58" },
  { label: "USIC", tel: "02 43 78 39 05" },
] as const

export function LearnMoreModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in">
      <Card className="w-full max-w-2xl relative max-h-[90vh] overflow-y-auto bg-white shadow-2xl border-slate-200">
        <Button variant="ghost" size="icon" className="absolute right-2 top-2 hover:bg-slate-100" onClick={onClose}>
          <X className="h-4 w-4 text-slate-500" />
        </Button>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-2xl text-blue-700">
            <Info className="h-6 w-6" />
            Informations
          </CardTitle>
          <CardDescription className="text-slate-500">Ressources utiles pour l'équipe Cardiomaine</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <h3 className="text-lg font-semibold border-b pb-2 text-slate-800">📞 Contacts Utiles</h3>
            <div className="grid md:grid-cols-3 gap-4 text-sm">
              {CONTACTS.map((c) => (
                <a
                  key={c.label}
                  href={`tel:${c.tel.replace(/\s/g, "")}`}
                  className="flex items-start gap-3 bg-blue-50 p-3 rounded-lg border border-blue-100 hover:bg-blue-100 transition-colors"
                >
                  <Phone className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <span>
                    <span className="block font-bold text-blue-900">{c.label}</span>
                    <span className="block text-slate-700 tabular-nums">{c.tel}</span>
                  </span>
                </a>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-lg font-semibold border-b pb-2 text-slate-800">📍 Adresses</h3>
            <div className="bg-slate-50 p-4 rounded-lg text-sm border border-slate-200">
              <p className="font-bold text-slate-900 text-base">Clinique du Pôle Santé Sud</p>
              <p className="text-slate-700 mt-1">28 Rue de Guetteloup</p>
              <p className="text-slate-700">72100 Le Mans</p>
              <a
                href="https://maps.google.com/?q=Clinique+du+Pôle+Santé+Sud+Le+Mans"
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline mt-3 inline-flex items-center gap-1 font-medium"
              >
                Voir sur la carte <ArrowRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
