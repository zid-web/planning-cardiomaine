'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Mic, MicOff, Upload, Loader2, CheckCircle2, AlertCircle, Copy } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { toast } from 'sonner'
import { DOCTORS } from '@/lib/constants'
import {
  buildCurrentWeekRequestPayload,
  getIsoWeekStartDate,
  toIsoDateLocal,
  type GenerateWeekRequestPayload,
} from '@/lib/guard-api-mapping'
import {
  isPlanningPdf,
  isPlanningSpreadsheet,
  parseCsvToMapped,
  parseExcelToMapped,
} from '@/lib/planning-import'
import {
  looksLikeNctScheduleText,
  parseNctAssignmentsFromText,
} from '@/lib/nct-command'
import {
  isDoctorInValidationError,
  parseVoiceCommandLocally,
  resolveAbsenceRange,
  resolveCommandDate,
  shouldUseLocalVoiceFallback,
} from '@/lib/voice-local-parse'
import {
  uploadPlanningPdfDirect,
  uploadPlanningPdfViaProxy,
} from '@/lib/pdf-upload-client'
import {
  collectSpeechTranscript,
  createFrSpeechRecognition,
  ensureMicrophonePermission,
  isRecoverableSpeechError,
  isSpeechRecognitionSupported,
  speechErrorMessage,
  type SpeechRecognitionLike,
} from '@/lib/speech-recognition'
import { formatPersonLabel } from "@/lib/doctor-code"

interface VoiceAndUploadPanelProps {
  onCommandExecuted?: (result: any) => void
  /** PDF multi-semaines : ouvre la revue d'import historique (admin) */
  onHistoryWeeksExtracted?: (weeks: unknown[]) => void
  isOpen?: boolean
  /** Monday of the current week (YYYY-MM-DD) */
  weekStartDate?: string
  /** ISO week number (used to derive week_type 1|2) */
  weekNumber?: number
  knownDoctors?: string[]
  /** Full GenerateWeekRequest; if omitted, built from weekStartDate + weekNumber */
  currentWeekRequest?: GenerateWeekRequestPayload
  vacations?: Array<{ doctor_id: string; start_date: string; end_date: string }>
}

export function VoiceAndUploadPanel({
  onCommandExecuted,
  onHistoryWeeksExtracted,
  isOpen = true,
  weekStartDate: initialWeekStartDate,
  weekNumber,
  knownDoctors = DOCTORS,
  currentWeekRequest,
  vacations = [],
}: VoiceAndUploadPanelProps) {
  const [transcript, setTranscript] = useState("")
  const [editedTranscript, setEditedTranscript] = useState("")
  const [isListening, setIsListening] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [status, setStatus] = useState<{
    type: "idle" | "loading" | "success" | "error"
    message: string
  }>({
    type: "idle",
    message: ""
  })
  const [uploadedFileName, setUploadedFileName] = useState("")
  const [uploadError, setUploadError] = useState("")

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const finalTranscriptRef = useRef("")
  /** Intention utilisateur : rester en écoute (ignore no-speech / fin Chrome). */
  const wantListeningRef = useRef(false)
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [speechSupported, setSpeechSupported] = useState(true)

  // Stoppe proprement le micro à la fermeture / démontage + détecte support client
  useEffect(() => {
    setSpeechSupported(isSpeechRecognitionSupported())
    return () => {
      wantListeningRef.current = false
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current)
        restartTimerRef.current = null
      }
      try {
        recognitionRef.current?.abort()
      } catch {
        /* ignore */
      }
      recognitionRef.current = null
    }
  }, [])

  const resolveWeekStart = useCallback(() => {
    return initialWeekStartDate || getIsoWeekStartDate(new Date())
  }, [initialWeekStartDate])

  const resolveWeekRequest = useCallback((): GenerateWeekRequestPayload => {
    if (currentWeekRequest) return currentWeekRequest
    return buildCurrentWeekRequestPayload({
      weekStartDate: resolveWeekStart(),
      weekNumber: weekNumber ?? 1,
      vacations,
    })
  }, [currentWeekRequest, resolveWeekStart, weekNumber, vacations])

  const stopListening = useCallback(() => {
    wantListeningRef.current = false
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
    try {
      recognitionRef.current?.stop()
    } catch {
      try {
        recognitionRef.current?.abort()
      } catch {
        /* ignore */
      }
    }
    setIsListening(false)
  }, [])

  const startListening = useCallback(async () => {
    if (!isSpeechRecognitionSupported()) {
      const msg = speechErrorMessage("not-supported")
      setStatus({ type: "error", message: msg })
      toast.error(msg)
      return
    }
    if (typeof window !== "undefined" && !window.isSecureContext) {
      const msg = speechErrorMessage("insecure-context")
      setStatus({ type: "error", message: msg })
      toast.error(msg)
      return
    }

    setStatus({ type: "loading", message: "Demande d’accès au micro…" })
    const perm = await ensureMicrophonePermission()
    if (!perm.ok) {
      const msg = speechErrorMessage(perm.error || "not-allowed")
      setStatus({ type: "error", message: msg })
      toast.error(msg)
      return
    }

    wantListeningRef.current = true
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }

    try {
      recognitionRef.current?.abort()
    } catch {
      /* ignore */
    }

    const recognition = createFrSpeechRecognition({ continuous: true })
    if (!recognition) {
      wantListeningRef.current = false
      const msg = speechErrorMessage("not-supported")
      setStatus({ type: "error", message: msg })
      toast.error(msg)
      return
    }

    finalTranscriptRef.current = ""
    setTranscript("")
    setEditedTranscript("")

    const scheduleRestart = () => {
      if (!wantListeningRef.current) return
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
      // Court délai : Chrome exige de ne pas rappeler start() synchrone dans onend/onerror
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null
        if (!wantListeningRef.current || !recognitionRef.current) return
        try {
          recognitionRef.current.start()
          setStatus({ type: "loading", message: "Écoute en cours… parlez maintenant" })
        } catch {
          // InvalidStateError si déjà démarré — ignorer
        }
      }, 280)
    }

    recognition.onstart = () => {
      if (!wantListeningRef.current) return
      setIsListening(true)
      setStatus({ type: "loading", message: "Écoute en cours… parlez maintenant" })
    }

    recognition.onresult = (event) => {
      const { finalText, displayText } = collectSpeechTranscript(
        event,
        finalTranscriptRef.current,
      )
      finalTranscriptRef.current = finalText ? `${finalText} ` : ""
      setTranscript(finalText)
      setEditedTranscript(displayText)
    }

    recognition.onerror = (event) => {
      const code = event.error || ""
      if (isRecoverableSpeechError(code)) {
        // Chrome continuous : no-speech / aborted très fréquents — ne pas toast ni couper
        if (code === "no-speech") {
          setStatus({
            type: "loading",
            message: "Toujours à l’écoute… parlez un peu plus fort ou rapprochez le micro",
          })
        }
        // onend suivra et relancera via scheduleRestart
        return
      }
      console.error("[app] Speech recognition error:", code)
      wantListeningRef.current = false
      const msg = speechErrorMessage(code)
      if (msg) {
        setStatus({ type: "error", message: msg })
        toast.error(msg)
      }
      setIsListening(false)
    }

    recognition.onend = () => {
      if (wantListeningRef.current) {
        // Fin « naturelle » Chrome (souvent après no-speech) → relancer
        scheduleRestart()
        return
      }
      setIsListening(false)
      const text = (finalTranscriptRef.current || "").trim()
      if (text) {
        setTranscript(text)
        setEditedTranscript(text)
        setStatus({
          type: "idle",
          message: "",
        })
      }
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch (err) {
      console.error("[app] SpeechRecognition.start failed:", err)
      // InvalidStateError : retry une fois après abort
      try {
        recognition.abort()
      } catch {
        /* ignore */
      }
      try {
        recognition.start()
      } catch (err2) {
        console.error("[app] SpeechRecognition.start retry failed:", err2)
        wantListeningRef.current = false
        const msg = speechErrorMessage("start-failed")
        setStatus({ type: "error", message: msg })
        toast.error(msg)
        setIsListening(false)
      }
    }
  }, [])

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening()
    } else {
      void startListening()
    }
  }, [isListening, startListening, stopListening])

  const sendVoiceCommand = useCallback(async (text: string) => {
    if (!text.trim()) {
      const errorMsg = "Veuillez entrer ou dicter une commande"
      setStatus({
        type: "error",
        message: errorMsg
      })
      toast.error(errorMsg)
      return
    }

    const trimmed = text.trim()
    setIsLoading(true)

    // Liste multi-dates NCT : application locale (évite matin/NCT + une seule semaine Render)
    if (looksLikeNctScheduleText(trimmed)) {
      const nctAssignments = parseNctAssignmentsFromText(trimmed).filter((a) =>
        knownDoctors.map((d) => d.toUpperCase()).includes(a.doctor.toUpperCase()),
      )
      if (nctAssignments.length === 0) {
        const errorMsg = "Aucune date NCT valide trouvée (format attendu : 2026-09-10 → M)"
        setStatus({ type: "error", message: errorMsg })
        toast.error(errorMsg)
        setIsLoading(false)
        return
      }

      setStatus({ type: "loading", message: `Application de ${nctAssignments.length} NCT…` })
      try {
        const successMessage = `${nctAssignments.length} dates NCT appliquées au planning`
        setStatus({ type: "success", message: successMessage })
        toast.success(successMessage)
        setTranscript("")
        setEditedTranscript("")
        onCommandExecuted?.({ nct_assignments: nctAssignments, message: successMessage })
        setTimeout(() => setStatus({ type: "idle", message: "" }), 3000)
      } finally {
        setIsLoading(false)
      }
      return
    }

    const payload = {
      text: trimmed,
      reference_date: toIsoDateLocal(new Date()),
      known_doctors: knownDoctors,
      current_week_request: resolveWeekRequest(),
    }

    // Tenter l'interprétation locale immédiate (<50ms)
    const localParsed = parseVoiceCommandLocally(trimmed, payload.reference_date, knownDoctors, resolveWeekStart())
    if (localParsed?.doctor_in) {
      const isAbsence = /^(VACANCES|CONGRES)$/.test(String(localParsed.activity))
      const successMessage = isAbsence
        ? `✨ ${formatPersonLabel(localParsed.doctor_in)} absent ${
            localParsed.end_date && localParsed.end_date !== localParsed.date
              ? `du ${localParsed.date} au ${localParsed.end_date}`
              : `le ${localParsed.date}`
          } — enregistrement du congé…`
        : `✨ Appliqué : ${formatPersonLabel(localParsed.doctor_in)} → ${localParsed.activity} (${localParsed.slot}) le ${localParsed.date}`
      setStatus({ type: "success", message: successMessage })
      toast.success(successMessage)
      setTranscript("")
      setEditedTranscript("")
      onCommandExecuted?.({
        parsed_command: localParsed,
        message: successMessage,
        local_fallback: true,
      })
      setTimeout(() => setStatus({ type: "idle", message: "" }), 3000)
      setIsLoading(false)
      return
    }

    setStatus({ type: "loading", message: "Interprétation de la consigne..." })

    try {
      // Proxy Next.js → backend Render (évite les problèmes CORS)
      const response = await fetch('/api/voice-command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })

      const data = await response.json()

      if (!response.ok) {
        const detail = data.error || data.detail || data.message
        const msg = typeof detail === 'string' ? detail : JSON.stringify(detail)

        // Repli local : doctor_in=null, ou slot/activité refusés par Render
        // (ex. weekend/ASTREINTE — le front mappe déjà via resolveRowKey).
        if (shouldUseLocalVoiceFallback(msg)) {
          const local = parseVoiceCommandLocally(trimmed, payload.reference_date, knownDoctors, resolveWeekStart())
          if (local?.doctor_in) {
            const reason = isDoctorInValidationError(msg)
              ? "le serveur n’a pas renvoyé doctor_in"
              : "combinaison créneau/activité refusée par le serveur — appliquée localement"
            const successMessage =
              `Interprétation locale : ${local.doctor_in} → ${local.activity}` +
              ` (${local.slot}) le ${local.date} (${reason})`
            setStatus({ type: "success", message: successMessage })
            toast.success(successMessage)
            setTranscript("")
            setEditedTranscript("")
            onCommandExecuted?.({
              parsed_command: local,
              message: successMessage,
              local_fallback: true,
            })
            setTimeout(() => setStatus({ type: "idle", message: "" }), 3000)
            return
          }
        }

        throw new Error(msg || 'Erreur lors du traitement de la commande')
      }

      // Normalise weekend/ASTREINTE si le backend les laisse passer un jour
      if (data?.parsed_command) {
        const pc = data.parsed_command
        if (pc.activity) pc.activity = String(pc.activity).toUpperCase()
        // Jour nommé = jour de la semaine affichée (le serveur compte à partir d'aujourd'hui)
        const localDate = resolveCommandDate(trimmed, payload.reference_date, resolveWeekStart())
        if (localDate) pc.date = localDate
        // Absence sur une période (« semaine 53 », « du 28/12 au 03/01 »)
        const range = resolveAbsenceRange(trimmed, payload.reference_date, resolveWeekStart())
        if (range && /VACANCES|CONGE|CONGRES/.test(String(pc.activity))) {
          pc.date = range.start
          pc.end_date = range.end
        }
        if (pc.activity === "NCT") {
          pc.slot = "nuit"
        }
        // Défensif : slot weekend + période explicite absente → garder weekend
        // (applyParsedCommandToSchedule / resolveRowKey gèrent déjà le mapping)
      }

      const successMessage = `Succès: ${data.message || 'Commande exécutée'}`
      setStatus({
        type: "success",
        message: successMessage
      })

      toast.success(successMessage)

      setTranscript("")
      setEditedTranscript("")

      if (onCommandExecuted) {
        onCommandExecuted(data)
      }

      setTimeout(() => {
        setStatus({ type: "idle", message: "" })
      }, 3000)
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : "Erreur lors du traitement de la commande"

      console.error("[voice] Command failed:", errorMessage)

      setStatus({
        type: "error",
        message: errorMessage
      })

      toast.error(errorMessage)
    } finally {
      setIsLoading(false)
    }
  }, [onCommandExecuted, knownDoctors, resolveWeekRequest, resolveWeekStart])

  const handleFileUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    // Upload PDF part directement vers Render (plus de limite body Vercel ~4,5 Mo).
    const maxUploadBytes = 12 * 1024 * 1024
    if (file.size > maxUploadBytes) {
      const msg =
        "Fichier trop volumineux (max 12 Mo). Compressez le PDF (9 pages scannées pèsent souvent trop)."
      setUploadError(msg)
      toast.error(msg)
      return
    }

    setUploadError("")
    setIsLoading(true)

    try {
      // G4: CSV / Excel — parse local, applique via mapped_existing_schedule
      if (isPlanningSpreadsheet(file)) {
        setStatus({ type: "loading", message: "Import CSV/Excel en cours..." })
        const name = file.name.toLowerCase()
        const result = name.endsWith(".csv") || file.type === "text/csv"
          ? parseCsvToMapped(await file.text())
          : parseExcelToMapped(await file.arrayBuffer())

        if (Object.keys(result.mapped).length === 0) {
          throw new Error("Aucune affectation trouvée dans le fichier")
        }

        setUploadedFileName(file.name)
        const successMessage = `Import ${name.endsWith(".csv") ? "CSV" : "Excel"} : ${Object.keys(result.mapped).length} case(s) (${result.rowCount} ligne(s))`
        setStatus({ type: "success", message: successMessage })
        toast.success(successMessage)
        result.warnings.slice(0, 3).forEach((w) => toast.warning(w))

        onCommandExecuted?.({
          mapped_existing_schedule: result.mapped,
          warnings: result.warnings,
        })

        setTimeout(() => setStatus({ type: "idle", message: "" }), 3000)
        return
      }

      if (!isPlanningPdf(file)) {
        setUploadError("Formats acceptés : PDF, CSV, XLSX")
        toast.error("Formats acceptés : PDF, CSV, XLSX")
        return
      }

      // Multi-pages Claude Vision ≫ timeout Vercel (504). Upload direct Render.
      setStatus({
        type: "loading",
        message:
          "Extraction PDF en cours (1–3 min pour un multi-pages)… Ne fermez pas l’onglet.",
      })

      const weekStart = resolveWeekStart()
      const maxAttempts = 2
      let data: Record<string, unknown> | null = null
      let lastError = "Erreur lors du upload du PDF"

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (attempt > 1) {
          setStatus({
            type: "loading",
            message: "Nouvelle tentative d’extraction PDF…",
          })
        }

        try {
          // 1) Direct Render (évite 504 Gateway Timeout du proxy Vercel)
          data = await uploadPlanningPdfDirect(file, weekStart)
          break
        } catch (directErr: unknown) {
          const de = directErr as Error & { status?: number; retryable?: boolean }
          lastError = de.message || lastError
          console.warn("[upload-pdf] direct Render failed:", lastError)

          // 2) Fallback proxy Next si CORS / réseau ; risque 504 sur multi-pages
          try {
            data = await uploadPlanningPdfViaProxy(file, weekStart)
            break
          } catch (proxyErr: unknown) {
            const pe = proxyErr as Error & { status?: number; retryable?: boolean }
            lastError = pe.message || lastError
            if (pe.status === 504 || /504|Gateway Timeout/i.test(lastError)) {
              lastError =
                "Timeout (504) : l’extraction multi-pages dépasse la limite Vercel. " +
                "Réessayez — l’upload part normalement vers Render en direct. " +
                "Si ça continue, utilisez l’alias Production stable (pas une URL preview dpl_…)."
            }
            const retryable =
              de.retryable === true ||
              pe.retryable === true ||
              /JSON malformé|Expecting value|504|502|503/i.test(lastError)
            if (!retryable || attempt === maxAttempts) {
              throw new Error(lastError)
            }
          }
        }
      }

      if (!data) {
        throw new Error(lastError)
      }

      setUploadedFileName(file.name)

      const weeks = Array.isArray(data.weeks) ? data.weeks : []
      if (weeks.length > 1 && onHistoryWeeksExtracted) {
        const successMessage = `PDF multi-semaines : ${weeks.length} pages extraites — revue requise`
        setStatus({ type: "success", message: successMessage })
        toast.success(successMessage)
        onHistoryWeeksExtracted(weeks)
        setTimeout(() => setStatus({ type: "idle", message: "" }), 3000)
        return
      }

      const warnCount = Array.isArray(data.warnings) ? data.warnings.length : 0
      const successMessage =
        warnCount > 0
          ? `PDF traité avec ${warnCount} avertissement(s)`
          : `PDF traité: ${(data.message as string) || "Fichier importé avec succès"}`

      setStatus({ type: "success", message: successMessage })
      toast.success(successMessage)
      onCommandExecuted?.(data)

      setTimeout(() => setStatus({ type: "idle", message: "" }), 3000)
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : "Erreur lors du traitement du fichier"
      setStatus({ type: "error", message: errorMessage })
      toast.error(errorMessage)
    } finally {
      setIsLoading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ""
      }
    }
  }, [onCommandExecuted, onHistoryWeeksExtracted, resolveWeekStart])

  const copyToClipboard = useCallback(() => {
    if (editedTranscript) {
      navigator.clipboard.writeText(editedTranscript)
      setStatus({
        type: "success",
        message: "Texte copié dans le presse-papiers"
      })
      setTimeout(() => setStatus({ type: "idle", message: "" }), 2000)
    }
  }, [editedTranscript])

  if (!isOpen) return null

  return (
    <Card className="mt-6 p-4 bg-gradient-to-br from-blue-50 to-indigo-50 border-blue-200 dark:from-blue-950 dark:to-indigo-950 dark:border-blue-800">
      <div className="space-y-4">
        {/* Titre et description */}
        <div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <Mic className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            Panneau Vocal & Upload
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            Reconnaissance vocale, import PDF (Render), ou CSV/Excel local
          </p>
        </div>

        {/* Section Reconnaissance Vocale */}
        <div className="space-y-3 p-3 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2">
            <div className={`w-3 h-3 rounded-full ${isListening ? 'bg-red-500 animate-pulse' : 'bg-gray-300'}`} />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {isListening ? "Écoute en cours..." : "Reconnaissance vocale"}
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Dictez une consigne (remplacement, garde, NCT, congés, vacation) puis{" "}
            <strong>Appliquer</strong> pour l’exécuter sur le planning. Chrome/Edge + micro autorisé.
            {!speechSupported && (
              <span className="block mt-1 text-amber-700">
                Ce navigateur ne supporte pas la dictée — saisissez le texte manuellement.
              </span>
            )}
          </p>

          {/* Bouton Écouter */}
          <button
            onClick={toggleListening}
            disabled={isLoading || (!speechSupported && !isListening)}
            className={`w-full py-2 px-3 rounded-lg font-medium text-sm transition-all flex items-center justify-center gap-2 ${
              isListening
                ? 'bg-red-500 hover:bg-red-600 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50'
            }`}
          >
            {isListening ? (
              <>
                <MicOff className="w-4 h-4" />
                Arrêter l'enregistrement
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                Commencer l'enregistrement
              </>
            )}
          </button>

          {/* Transcription / saisie manuelle — toujours visible (y compris pendant l’écoute) */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Commande (dictée ou saisie manuelle):
            </label>
            <textarea
              value={editedTranscript}
              onChange={(e) => setEditedTranscript(e.target.value)}
              className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-800 dark:text-white resize-none"
              rows={3}
              placeholder='Ex: "demain S remplace B en garde de nuit"'
            />

            {/* Boutons d'action */}
            <div className="flex gap-2">
              <button
                onClick={() => copyToClipboard()}
                disabled={!editedTranscript.trim()}
                className="flex-1 py-2 px-3 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Copy className="w-4 h-4" />
                Copier
              </button>
              <button
                onClick={() => {
                  if (isListening) stopListening()
                  void sendVoiceCommand(editedTranscript)
                }}
                disabled={isLoading || !editedTranscript.trim()}
                className="flex-1 py-2 px-3 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Envoi en cours...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Appliquer
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Section Upload PDF / CSV / Excel */}
        <div className="space-y-3 p-3 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Import PDF / CSV / Excel
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            CSV/XLSX : colonnes <code>activite,LUNDI,…,DIMANCHE</code> (initiales séparées par virgule).
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.csv,.xlsx,.xls,application/pdf,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleFileUpload}
            disabled={isLoading}
            className="w-full text-sm text-gray-500 dark:text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 file:transition-colors file:cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          />

          {uploadedFileName && (
            <p className="text-sm text-green-600 dark:text-green-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              {uploadedFileName}
            </p>
          )}

          {uploadError && (
            <p className="text-sm text-red-600 dark:text-red-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              {uploadError}
            </p>
          )}
        </div>

        {/* Messages de statut */}
        {status.type !== "idle" && (
          <div
            className={`p-3 rounded-lg text-sm flex items-center gap-2 ${
              status.type === "loading"
                ? "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200"
                : status.type === "success"
                ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200"
                : "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200"
            }`}
          >
            {status.type === "loading" && <Loader2 className="w-4 h-4 animate-spin" />}
            {status.type === "success" && <CheckCircle2 className="w-4 h-4" />}
            {status.type === "error" && <AlertCircle className="w-4 h-4" />}
            <span>{status.message}</span>
          </div>
        )}
      </div>
    </Card>
  )
}
export default VoiceAndUploadPanel;
