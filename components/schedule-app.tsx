"use client"

import { relocateDisplacedProposals } from "@/lib/clinical-priority"
import { absentOnPlanning, isAbsenceRow } from "@/lib/absence-rows"
import React, { useState, useMemo, useCallback, useEffect, useDeferredValue, lazy, Suspense } from "react"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Calendar,
  CalendarCheck2,
  CalendarDays,
  CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileDown,
  History,
  Home,
  Info,
  Key,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Mail,
  MessageSquare,
  Mic,
  Moon,
  Palmtree,
  Plus,
  RefreshCw,
  Search,
  Share,
  Smartphone,
  Sparkles,
  Sun,
  Eraser,
  Trash2,
  TrendingUp,
  User,
  UserCog,
  Users,
  Wifi,
  WifiOff,
  X,
  Lock,
  Unlock,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Calendar as WeekPickerCalendar } from "@/components/ui/calendar"
import { fr as frLocale } from "date-fns/locale"
import { Card, CardTitle, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { CardiomaineMark } from "@/components/brand/cardiomaine-mark"
import { LiveClock } from "@/components/live-clock"
import { LearnMoreModal } from "@/components/learn-more-modal"
import { noteRemovedDoctors, openClearedCells, settleClearedCells } from "@/lib/cleared-cells"
import { finalizeImportedCells } from "@/lib/voice-import-apply"
import type { CellData, FullSchedule, ScheduleData } from "@/lib/types"
import { ACTIVITY_ICONS, DAYS, DOCTOR_COLORS, DOCTORS } from "@/lib/constants"
import { adminEditsAreValidated } from "@/lib/staff-admin"
import { generateWeekSchedule, getWeekDates, getWeekNumber, getFrenchPublicHolidays } from "@/lib/schedule-utils"
import { groupStartingAt, ROW_GROUPS, rowGroupOf, rowGroupScreenColors, type RowGroupId } from "@/lib/row-groups"
import {
  calculateMonthlyWorkloadStats,
  sortedTaskEntries,
  sortedWorkloadEntries,
} from "@/lib/scheduler-algo"
import { canAssignDoctor, detectConflict, isDoctorUnavailable } from "@/lib/assignment-validation"
import { isOnLeave } from "@/lib/forced-assignments"
import {
  getCellDisplayAssignees,
  isListedDoctor,
  normalizeRemplacantLabel,
  formatPersonLabel,
} from "@/lib/doctor-code"
import {
  countDoctorInCell,
  isEttTesseSlotClosed,
  isIrmSlotClosed,
  formatDoctorWithDoublon,
  isDoublonEligibleRow,
  sisterRoomForDoublon,
} from "@/lib/slot-blocking"
import { appendSpecialDoctorLabel } from "@/lib/special-activity-labels"
import { isIdleHorsSiteGrey, isSlotClosed } from "@/lib/closed-slots"
import { applyServerVoiceCommands, type ServerVoiceCommand } from "@/lib/voice-commands"
import { generateGuardsViaAPI as generateGuardsViaAPIAction } from "@/app/actions/guard-api-actions"
import { defaultWeekGenerationParams, toSolverWeekGenerationOverrides } from "@/lib/week-generation-params"
import { mondayOfWeekKey } from "@/lib/semester-guard-slots"
import { buildPatternStatsFromFull } from "@/lib/pattern-replay"
import { computeRuleConflicts, ruleConflictKey } from "@/lib/rule-conflicts"
import { stressRepeatWarning } from "@/lib/stress-weekly"
import { holidayNameForWeekDay, isHolidayClosedSlot } from "@/lib/holiday-closed"
import { isVisiteRow, spreadVisiteAcrossWeek } from "@/lib/visite-rotation"
import { Switch } from "@/components/ui/switch"
import { applyOffSiteSlotRestriction, isWeekendDay } from "@/lib/slot-blocking"
import {
  isOffSiteRow,
  offSiteSlotOf,
  OFF_SITE_SLOT_BADGES,
  OFF_SITE_SLOT_LABELS,
  OFF_SITE_SLOT_ORDER,
} from "@/lib/off-site-slots"
import type { OffSiteSlot } from "@/lib/types"
import {
  applyStructuralConstraints,
  schedulesDiffer,
  twinCoroAtlRow,
} from "@/lib/apply-structural-constraints"
import {
  extractSundayNightGuardDoctor,
  nextIsoWeekKey,
  nightGuardDoctorsOnDay,
  placeMondayRecoveryFromSundayNight,
  previousIsoWeekKey,
  syncRecoveryOffsAfterNightGuardChange,
} from "@/lib/half-day-off"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import { cn } from "@/lib/utils"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  getScheduleHistory,
  saveScheduleToDb as saveScheduleToDbAction,
  type ScheduleHistoryRow,
} from "@/app/actions/schedule-actions"
import { trackBusy } from "@/lib/app-busy"
import type { ScheduleSaveSource } from "@/lib/schedule-diff"
import { getLastSundayGuardDoctor, recordLastComboGardeFromSchedule } from "@/app/actions/guard-api-actions"
import { getMyPrivateNote, getAllPrivateNotesForDate, upsertPrivateNote, deletePrivateNote } from "@/app/actions/private-notes-actions"
import { applyClinicalRotationRules } from "@/lib/clinical-rotation-diversity"
import { sendDoctorMessage, getMyDoctorMessages, getMyReceivedDoctorMessages, markDoctorMessagesRead, deleteDoctorMessage, type DoctorMessage } from "@/app/actions/doctor-messages-actions"
import { ADMIN_RECIPIENT_CODES } from "@/lib/admin-recipients"
import {
  submitVacationRequest,
  getMyVacationRequests,
  getAllVacationRequests,
  decideVacationRequest,
  cancelVacationRequest,
  type VacationRequest,
} from "@/app/actions/vacation-request-actions"
import { VacationRequestsPanel } from "@/components/vacation-requests-panel"
import { getAdminInboxCounts, type AdminInboxCounts } from "@/app/actions/inbox-actions"
import { listRemovedAssignments, weekOverlapsRange, type RemovedAssignment } from "@/lib/vacation-impact"
import { getChangeRequestsHistory } from "@/app/actions/change-request-actions"
import { isWomComboWeekend } from "@/lib/weekend-wom-rules"
import { addVacation, getAllVacations } from "@/app/actions/vacation-actions"
import { applyChangeRequest, rejectChangeRequest, deleteChangeRequest, getChangeRequestsForWeek } from "@/app/actions/change-request-actions"
import { VacationsButton } from "@/components/vacations-button"
import { VacationsBadge } from "@/components/vacations-badge"
import { TodayView } from "@/components/today-view"
import { WeekView } from "@/components/week-view"
import { listConflicts } from "@/lib/planning-insights"
import { isMovableRow, planMove, removeDoctorFromCellData, writeCell, type CellChange, type MoveRequest } from "@/lib/planning-move"
import {
  AppSidebar,
  CommandPalette,
  MobileNav,
  NotificationsBell,
  ShortcutsDialog,
  useAppShortcuts,
  type AppAction,
  type AppNotification,
  APP_TABS,
  type AppTab,
} from "@/components/premium/navigation"
import { GridContextMenu, GridToolbar, EMPTY_GRID_FILTER, type GridFilter } from "@/components/premium/grid-tools"
import { useIsDark } from "@/components/premium/use-display"
import { DoctorVacation } from "@/lib/types"

// Enregistrements et générations suivis : la mise à jour automatique de l'app
// attend qu'ils soient terminés avant de recharger (`lib/app-busy.ts`).
const saveScheduleToDb = (...args: Parameters<typeof saveScheduleToDbAction>) =>
  trackBusy(saveScheduleToDbAction(...args))
/** Enregistre une semaine et lève en cas de refus (`saveScheduleToDb` renvoie `{ error }` sans lever). */
const saveWeekOrThrow = async (...args: Parameters<typeof saveScheduleToDb>) => {
  const res = await saveScheduleToDb(...args)
  if (res?.error) throw new Error(res.error)
  return res
}

const generateGuardsViaAPI = (...args: Parameters<typeof generateGuardsViaAPIAction>) =>
  trackBusy(generateGuardsViaAPIAction(...args))

const VoiceAndUploadPanel = lazy(() =>
  import("@/components/VoiceAndUploadPanel").then((m) => ({ default: m.VoiceAndUploadPanel })),
)
// Dialogues lourds (recharts, etc.) : chargés à la première ouverture, pas au démarrage.
const DashboardView = lazy(() =>
  import("./premium/dashboard-view").then((m) => ({ default: m.DashboardView })),
)
const TeamView = lazy(() => import("./premium/team-view").then((m) => ({ default: m.TeamView })))
const MonthView = lazy(() => import("./premium/month-view").then((m) => ({ default: m.MonthView })))
const DoctorSheet = lazy(() => import("./premium/doctor-sheet").then((m) => ({ default: m.DoctorSheet })))
const StatsDialog = lazy(() => import("./stats-dialog").then((m) => ({ default: m.StatsDialog })))
const GuardCalendarDialog = lazy(() =>
  import("./guard-calendar-dialog").then((m) => ({ default: m.GuardCalendarDialog })),
)
const SixMonthProjectionDialog = lazy(() =>
  import("./six-month-projection-dialog").then((m) => ({ default: m.SixMonthProjectionDialog })),
)

/** Comptes non-admin qui consultent le calendrier NCT (lecture seule). */
const NCT_VIEWER_CODES: readonly string[] = ["W", "Q"]

/** Comptes non-admin qui consultent le calendrier des astreintes de nuit (lecture seule). M est admin : il le modifie. */
const ATL_NIGHT_VIEWER_CODES: readonly string[] = ["W"] // toujours en lecture seule
/** Comptes non-admin qui modifient le calendrier des astreintes de nuit (et rien d'autre du planning). */
const ATL_NIGHT_EDITOR_CODES: readonly string[] = ["O"]

const AtlNightCalendarModal = lazy(() =>
  import("@/components/atl-night-calendar-modal").then((m) => ({ default: m.AtlNightCalendarModal })),
)
const NctCalendarModal = lazy(() =>
  import("@/components/nct-calendar-modal").then((m) => ({ default: m.NctCalendarModal })),
)
const VacationsModal = lazy(() =>
  import("@/components/vacations-modal").then((m) => ({ default: m.VacationsModal })),
)
const GuardGenerationButton = lazy(() =>
  import("@/components/guard-generation-button").then((m) => ({ default: m.GuardGenerationButton })),
)
const HistoryImportDialog = lazy(() =>
  import("@/components/history-import-dialog").then((m) => ({ default: m.HistoryImportDialog })),
)
import { createClient } from "@/lib/supabase/client"
import { clearSolverProposals } from "@/lib/clear-solver-proposals"
import { replaceNursePartnerOnEe } from "@/lib/nurse-rules"
import { proposalsBlockingManualAdd, replaceProposedDoctorsInTarget, stripDoctorFromProposalCells } from "@/lib/manual-over-proposals"
import type { PdfWeekExtraction } from "@/lib/history-import"
import { loadFullScheduleFromDb } from "@/app/actions/schedule-actions"
import {
  applyMappedExistingSchedule,
  applyParsedCommandToSchedule,
  applyPdfExtractionToSchedule,
  buildCurrentWeekRequestPayload,
  getIsoWeekStartDate,
  mergeAssignmentsIntoSchedule,
  mergeSolverWeekIntoExisting,
  isSolverProposalCell,
  countSolverProposalCells,
} from "@/lib/guard-api-mapping"
import { toast } from "sonner"
import {
  applyNctAssignmentsToFullSchedule,
  dayNameFromIsoDateLocal,
  type NctAssignment,
  weekKeyFromIsoDate,
} from "@/lib/nct-command"
import {
  diffNctCalendars,
  normalizeNctCalendar,
  setNctCalendar,
  withNctEntry,
  type NctEntry,
} from "@/lib/nct-calendar"
import { loadNctCalendar, saveNctCalendar } from "@/app/actions/nct-calendar-actions"
import {
  ATL_NIGHT_DOCTORS,
  ATL_NIGHT_ROW,
  autoFillAtlNightMonth,
  countAtlNightsInSchedules,
  dayNameOfDate,
  isoWeekKeyOfDate,
  normalizeAtlNightCalendar,
  setAtlNightCalendar,
  withAtlNightEntry,
  type AtlNightEntry,
} from "@/lib/atl-night-calendar"
import { loadAtlNightCalendar, saveAtlNightCalendar } from "@/app/actions/atl-night-calendar-actions"
import { schoolHolidayZoneB } from "@/lib/french-calendar"
import { applyUGardePriorityOverCsTessee } from "@/lib/garde-matin-rules"

type ChangeRequest = {
  id: string
  requester_id: string | null
  week_key: string
  day_name: string
  row_key: string
  slot: string | null
  current_doctor: string | null
  requested_doctor: string
  reason: string | null
  status: "pending" | "approved" | "rejected"
  admin_comment: string | null
  created_at: string
  updated_at: string
}

function formatWeekKey(date: Date) {
  const { year, week } = getWeekNumber(date)
  return `${year}-W${String(week).padStart(2, "0")}`
}

export function ScheduleApp({
  currentUser,
  doctorCode,
  isAdmin,
  fullSchedule,
  setFullSchedule,
  onLogout,
  onChangePassword,
}: {
  currentUser: string
  doctorCode: string
  isAdmin: boolean
  fullSchedule: FullSchedule
  setFullSchedule: React.Dispatch<React.SetStateAction<FullSchedule>>
  onLogout: () => void
  onChangePassword: () => void
}) {
  // `selectedTab` : surbrillance immédiate du bouton ; `activeTab` : contenu, différé —
  // le rendu de la grille globale (INP) ne bloque plus le clic sur l'onglet.
  // Accueil = vue Globale, sur la semaine de la date de connexion (consigne 21/12/2026)
  const [selectedTab, setActiveTab] = useState<AppTab>("all")
  const activeTab = useDeferredValue(selectedTab)
  const [highlightMyShifts, setHighlightMyShifts] = useState(false)
  const [currentDate, setCurrentDate] = useState(new Date()) // Track current date

  // Retour dans l'app après une longue absence (onglet / appli mobile restés ouverts) : même
  // accueil qu'à la connexion — vue Globale, semaine du jour.
  useEffect(() => {
    const AWAY_MS = 30 * 60 * 1000
    let hiddenAt: number | null = null
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now()
      } else if (hiddenAt !== null && Date.now() - hiddenAt >= AWAY_MS) {
        hiddenAt = null
        setActiveTab("all")
        setCurrentDate(new Date())
      }
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])
  const [selectedCell, setSelectedCell] = useState<{ row: string; day: string } | null>(null)
  const isDark = useIsDark()
  const [searchOpen, setSearchOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [doctorSheet, setDoctorSheet] = useState<string | null>(null)
  const [gridFilter, setGridFilter] = useState<GridFilter>(EMPTY_GRID_FILTER)
  /** Menu « Déplacer » : médecin en attente d'une case d'arrivée (clic ou doigt). */
  const [moving, setMoving] = useState<{ doctor: string; row: string; day: string } | null>(null)
  /** Case ou ligne à montrer dans la grille dès qu'elle est affichée. */
  const [reveal, setReveal] = useState<{ row: string; day?: string } | null>(null)
  const gridRef = React.useRef<HTMLDivElement>(null)
  const draggedDoctor = React.useRef<Omit<MoveRequest, "to"> | null>(null)
  const { setTheme } = useTheme()
  const [noteModalOpen, setNoteModalOpen] = useState(false)
  // Hauteur réellement visible (hors clavier virtuel) pour la fenêtre "Notes du
  // jour" : sur iPhone/Android, `fixed inset-0` ne se redimensionne pas
  // toujours correctement quand le clavier s'ouvre, ce qui pousse le bouton
  // "Valider" hors de l'écran visible (confirmé utilisateur, tél. iOS + Android).
  const [noteModalViewportHeight, setNoteModalViewportHeight] = useState<number | null>(null)
  useEffect(() => {
    if (!noteModalOpen) return
    const vv = typeof window !== "undefined" ? window.visualViewport : null
    if (!vv) return
    const update = () => setNoteModalViewportHeight(vv.height)
    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
    }
  }, [noteModalOpen])
  const [currentNote, setCurrentNote] = useState("")
  const [noteDay, setNoteDay] = useState("")
  const [learnMoreOpen, setLearnMoreOpen] = useState(false)
  const [showWorkloadStats, setShowWorkloadStats] = useState(false)
  const [showGuardPicks, setShowGuardPicks] = useState(false)
  const [showSixMonthProjection, setShowSixMonthProjection] = useState(false)
  const [vacations, setVacations] = useState<DoctorVacation[]>([])
  // Instantané du planning juste avant "Générer" (par semaine) - permet au
  // bouton "Retour" de restaurer l'état d'avant sans valider les
  // propositions (confirmé utilisateur 31/07/2026).
  const [preGenerationSnapshot, setPreGenerationSnapshot] = useState<
    Record<string, ScheduleData | undefined>
  >({})
  /** false tant que getAllVacations n’a pas répondu — évite d’écraser Congés/Rythmo avec []. */
  const [vacationsReady, setVacationsReady] = useState(false)
  /** Garde nuit dimanche semaine précédente → ½ off lundi (apm / matin si habituel). */
  const [previousSundayGuardDoctor, setPreviousSundayGuardDoctor] = useState<string | null>(null)
  const [vacationsModalOpen, setVacationsModalOpen] = useState(false)
  // Calendrier NCT modifiable (settings.nct_calendar) — voir lib/nct-calendar.ts
  const [nctCalendar, setNctCalendarState] = useState<NctEntry[]>([])
  /** false tant que le calendrier n'est pas chargé — évite de réinjecter une date supprimée. */
  const [nctReady, setNctReady] = useState(false)
  const [nctModalOpen, setNctModalOpen] = useState(false)
  // Calendrier NCT : édition réservée à l'admin ; consultation seule pour W et Q.
  const canViewNct = !isAdmin && NCT_VIEWER_CODES.includes(doctorCode.trim().toUpperCase())
  // Calendrier des astreintes ATL Nuit (settings.atl_night_calendar) — voir lib/atl-night-calendar.ts
  const [atlNightCalendar, setAtlNightCalendarState] = useState<AtlNightEntry[]>([])
  const [atlNightModalOpen, setAtlNightModalOpen] = useState(false)
  const canViewAtlNight =
    !isAdmin &&
    [...ATL_NIGHT_VIEWER_CODES, ...ATL_NIGHT_EDITOR_CODES].includes(doctorCode.trim().toUpperCase())
  // W et O : calendrier « Astreinte nuit » en lecture seule, même avec un compte admin.
  const atlNightReadOnly =
    ATL_NIGHT_VIEWER_CODES.includes(doctorCode.trim().toUpperCase()) ||
    (!isAdmin && !ATL_NIGHT_EDITOR_CODES.includes(doctorCode.trim().toUpperCase()))
  const [selectedDoctorForVacations, setSelectedDoctorForVacations] = useState<string>("")
  const [generatedScheduleWarnings, setGeneratedScheduleWarnings] = useState<string[]>([])
  const [voicePanelOpen, setVoicePanelOpen] = useState(false)
  const [changeRequests, setChangeRequests] = useState<ChangeRequest[]>([])
  const [showRequests, setShowRequests] = useState(false)
  const [requestsTab, setRequestsTab] = useState<"messages" | "demandes" | "conges">("messages")
  const [privateNotesList, setPrivateNotesList] = useState<any[]>([])
  // Historique des demandes archivées (confirmé utilisateur 01/08/2026).
  const [showRequestsHistory, setShowRequestsHistory] = useState(false)
  const [requestsHistory, setRequestsHistory] = useState<any[]>([])
  const [requestModal, setRequestModal] = useState<{
    open: boolean
    row: string
    day: string
    slot?: string
    currentDoctor?: string
  }>({ open: false, row: "", day: "" })
  const [requestedDoctor, setRequestedDoctor] = useState("")
  const [reason, setReason] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [historyRows, setHistoryRows] = useState<ScheduleHistoryRow[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [realtimeStatus, setRealtimeStatus] = useState<"connecting" | "live" | "error">("connecting")
  // Utilisateurs connectés en temps réel (Supabase Presence) - visible admin
  // uniquement, confirmé utilisateur 01/08/2026.
  const [connectedUsers, setConnectedUsers] = useState<string[]>([])
  // Note privée admin -> médecin (confirmé utilisateur 01/08/2026).
  const [myPrivateNote, setMyPrivateNote] = useState("")
  // Discussion médecin -> admin (rubrique Messagerie & Demandes, onglet Messages)
  const [doctorMessages, setDoctorMessages] = useState<DoctorMessage[]>([])
  const [allDoctorMessages, setAllDoctorMessages] = useState<DoctorMessage[]>([])
  const [newDoctorMessageText, setNewDoctorMessageText] = useState("")
  const [newDoctorMessageTarget, setNewDoctorMessageTarget] = useState("")
  const [sendingDoctorMessage, setSendingDoctorMessage] = useState(false)
  // Demandes de congés médecin -> admin (même panneau, onglet Congés)
  const [myVacationRequests, setMyVacationRequests] = useState<VacationRequest[]>([])
  const [allVacationRequests, setAllVacationRequests] = useState<VacationRequest[]>([])
  // UUID auth de l'utilisateur courant (distinct de currentUser = code
  // médecin) - nécessaire pour filtrer "mes demandes" par requester_id.
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [privateNoteModal, setPrivateNoteModal] = useState<{ open: boolean; targetDoctor: string; text: string }>({
    open: false,
    targetDoctor: "",
    text: "",
  })
  const [praticienPopoverOpen, setPraticienPopoverOpen] = useState(false)
  const [weekPickerOpen, setWeekPickerOpen] = useState(false)
  /** In Global view the admin toolbar starts collapsed to free vertical space for the grid */
  const [toolbarExpanded, setToolbarExpanded] = useState(false)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [historyWeeks, setHistoryWeeks] = useState<PdfWeekExtraction[]>([])
  const [historyImportOpen, setHistoryImportOpen] = useState(false)
  const [remplacantInput, setRemplacantInput] = useState("")
  /**
   * Visite : la rotation remplit déjà la semaine (lundi → vendredi). Une saisie
   * manuelle ne modifie que le jour choisi (consigne 23/11/2026) ; l'admin peut
   * activer le report pour changer toute la semaine d'un coup.
   */
  const [spreadVisiteToWeek, setSpreadVisiteToWeek] = useState(false)

  const supabase = useMemo(() => createClient(), [])

  // UUID auth de l'utilisateur courant - nécessaire pour filtrer "mes
  // demandes" par requester_id (confirmé utilisateur 01/08/2026).
  useEffect(() => {
    supabase.auth.getUser().then(({ data }: { data: { user: { id: string } | null } }) => {
      setCurrentUserId(data.user?.id || null)
    })
  }, [supabase])
  // Réveil du solveur Render à l'ouverture de l'application — **admins
  // uniquement**, eux seuls lancent « Générer ».
  // Le plan gratuit endort le service après 15 min d'inactivité et le
  // keep-alive GitHub ne couvre que les heures ouvrées (voir
  // .github/workflows/keep-alive.yml) : ce ping lance le démarrage à froid
  // (~30-60 s) pendant que l'admin consulte la grille, au lieu de le lui
  // faire subir au premier « Générer ». Le réveiller pour un praticien qui
  // ne génère jamais ne ferait que consommer des instance hours.
  // Fire-and-forget : un échec est sans conséquence, la génération
  // réessaiera de toute façon.
  useEffect(() => {
    if (!isAdmin) return
    void fetch("/api/ping-solver", { cache: "no-store" }).catch(() => {})
  }, [isAdmin])

  const router = useRouter()
  const isGlobalView = activeTab === "all"
  const compactHeader = isGlobalView && !toolbarExpanded

  const currentWeekInfo = useMemo(() => getWeekNumber(currentDate), [currentDate])
  const weekKey = useMemo(() => formatWeekKey(currentDate), [currentDate])
  // Recalculés seulement au changement de semaine (pas à chaque jour : balayage Aujourd'hui fluide,
  // sans relancer la lecture réseau de la garde du dimanche précédent).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const weekDates = useMemo(() => getWeekDates(currentDate), [weekKey])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const isoWeekStart = useMemo(() => getIsoWeekStartDate(currentDate), [weekKey])

  // Alertes « Générer » : liées à la semaine affichée uniquement
  useEffect(() => {
    setGeneratedScheduleWarnings([])
  }, [weekKey])

  // Garde nuit dimanche de la semaine précédente (mémoire d’abord, sinon DB)
  useEffect(() => {
    const prevKey = previousIsoWeekKey(weekKey)
    const fromMemory = prevKey ? extractSundayNightGuardDoctor(fullSchedule[prevKey]) : null
    if (fromMemory) {
      setPreviousSundayGuardDoctor(fromMemory)
      return
    }
    let cancelled = false
    void getLastSundayGuardDoctor(isoWeekStart).then((doc) => {
      if (!cancelled) setPreviousSundayGuardDoctor(doc)
    })
    return () => {
      cancelled = true
    }
  }, [weekKey, isoWeekStart, fullSchedule])

  // Load vacations on mount
  useEffect(() => {
    void loadVacations()
  }, [])

  // Calendrier NCT : version personnalisée en base, sinon défaut
  useEffect(() => {
    let cancelled = false
    void loadNctCalendar()
      .then((list) => {
        if (cancelled) return
        setNctCalendar(list)
        setNctCalendarState(list)
      })
      .catch((err) => console.warn("[schedule-app] Calendrier NCT non chargé:", err))
      .finally(() => {
        if (!cancelled) setNctReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const loadVacations = async (): Promise<DoctorVacation[]> => {
    try {
      const data = await getAllVacations()
      setVacations(data)
      setVacationsReady(true)
      return data
    } catch (error) {
      console.error("[app] Error loading vacations:", error)
      // Ne pas marquer ready : évite de reconstruire Congés=[] et de réinjecter Rythmo
      return []
    }
  }

  /** Refresh congés → planning immédiat (liste optimiste si fournie par la modale). */
  const handleVacationsUpdated = useCallback(async (next?: DoctorVacation[]) => {
    if (next) {
      setVacations(next)
      setVacationsReady(true)
      return
    }
    await loadVacations()
  }, [])

  const refreshRequests = useCallback(async () => {
    const data = await getChangeRequestsForWeek(weekKey)
    setChangeRequests((data as ChangeRequest[]) || [])
  }, [weekKey])

  useEffect(() => {
    void refreshRequests()
  }, [refreshRequests])

  // « Boîte de réception » admin : demandes de congés en attente + messages non
  // lus + demandes de changement en attente (toutes semaines). Rafraîchie à
  // l'ouverture, chaque minute, au retour dans l'app et après chaque action.
  const [inboxCounts, setInboxCounts] = useState<AdminInboxCounts | null>(null)
  const refreshInbox = useCallback(async () => {
    if (!isAdmin) return
    const counts = await getAdminInboxCounts()
    if (counts) setInboxCounts(counts)
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) return
    void refreshInbox()
    const interval = window.setInterval(() => void refreshInbox(), 60_000)
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshInbox()
    }
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("focus", onVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("focus", onVisible)
    }
  }, [isAdmin, refreshInbox])

  const inboxTotal = inboxCounts
    ? inboxCounts.vacationPending + inboxCounts.messagesUnread + inboxCounts.changePending
    : 0
  const inboxTitle = inboxCounts
    ? [
        inboxCounts.messagesUnread ? `${inboxCounts.messagesUnread} message(s) non lu(s)` : null,
        inboxCounts.vacationPending ? `${inboxCounts.vacationPending} demande(s) de congé` : null,
        inboxCounts.changePending ? `${inboxCounts.changePending} demande(s) de changement` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : ""

  // Sync planning en temps réel via Supabase Realtime — **tous les rôles**
  // (admins et médecins : l'app installée sur téléphone reflète les
  // modifications sans recharger). Seuls les admins reçoivent un toast.
  useEffect(() => {
    setRealtimeStatus("connecting")
    const channel = supabase
      .channel("planning-schedules")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "schedules" },
        (payload: { new: unknown }) => {
          const row = payload.new as {
            week_key?: string
            schedule_data?: ScheduleData
            updated_by?: string
          } | null
          if (!row?.week_key || row.week_key === "full_schedule") return
          if (row.updated_by && row.updated_by === currentUser) return
          if (!row.schedule_data) return

          setFullSchedule((prev) => ({
            ...prev,
            [row.week_key!]: row.schedule_data!,
          }))
          if (isAdmin) {
            toast.message(`Planning ${row.week_key} synchronisé`, {
              description: row.updated_by ? `par ${row.updated_by}` : undefined,
            })
          }
        },
      )
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") setRealtimeStatus("live")
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setRealtimeStatus("error")
      })

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [supabase, isAdmin, currentUser, setFullSchedule])

  /** Recharge le calendrier ATL Nuit depuis la base (chargement + modification par un autre admin). */
  const reloadAtlNightCalendar = useCallback(async () => {
    try {
      const list = await loadAtlNightCalendar()
      setAtlNightCalendar(list)
      setAtlNightCalendarState(list)
    } catch (err) {
      console.warn("[schedule-app] Calendrier ATL Nuit non chargé:", err)
    }
  }, [])

  useEffect(() => {
    void reloadAtlNightCalendar()
  }, [reloadAtlNightCalendar])

  /** Recharge le calendrier NCT depuis la base (modifié par un autre admin). */
  const reloadNctCalendar = useCallback(async () => {
    try {
      const list = await loadNctCalendar()
      setNctCalendar(list)
      setNctCalendarState(list)
    } catch (err) {
      console.warn("[schedule-app] Calendrier NCT non rechargé:", err)
    }
  }, [])

  // Congés et calendrier NCT en temps réel (tables ajoutées à supabase_realtime
  // par la migration 20261003000000 — sans elle ces abonnements restent
  // silencieux et la resynchronisation au retour dans l'app prend le relais).
  useEffect(() => {
    const channel = supabase
      .channel("planning-vacations-settings")
      .on("postgres_changes", { event: "*", schema: "public", table: "doctor_vacations" }, () => {
        void loadVacations()
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "settings" },
        (payload: { new?: { key?: string } | null; old?: { key?: string } | null }) => {
          const key = payload.new?.key ?? payload.old?.key
          if (!key || key === "nct_calendar") void reloadNctCalendar()
          if (!key || key === "atl_night_calendar") void reloadAtlNightCalendar()
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, reloadNctCalendar, reloadAtlNightCalendar])

  // Retour dans l'app (téléphone sorti de veille, onglet réactivé, réseau
  // revenu) : les websockets sont coupés en arrière-plan, surtout sur iOS, et
  // des événements ont pu être manqués. On recharge tout depuis la base, au
  // plus une fois toutes les 20 s.
  const lastResyncRef = React.useRef(0)
  const hiddenAtRef = React.useRef<number | null>(null)
  useEffect(() => {
    const resync = async () => {
      const now = Date.now()
      if (now - lastResyncRef.current < 20_000) return
      lastResyncRef.current = now
      try {
        const [full] = await Promise.all([
          loadFullScheduleFromDb(),
          loadVacations(),
          reloadNctCalendar(),
          reloadAtlNightCalendar(),
          refreshRequests(),
        ])
        if (full && typeof full === "object") {
          setFullSchedule((prev) => ({ ...prev, ...(full as FullSchedule) }))
        }
      } catch (err) {
        console.warn("[schedule-app] Resynchronisation échouée:", err)
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now()
        return
      }
      const hiddenFor = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0
      hiddenAtRef.current = null
      if (hiddenFor >= 5_000) void resync()
    }
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void resync() // restauration depuis le bfcache (Safari / iOS)
    }
    const onOnline = () => void resync()
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pageshow", onPageShow)
    window.addEventListener("online", onOnline)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pageshow", onPageShow)
      window.removeEventListener("online", onOnline)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadNctCalendar, refreshRequests])

  // Demandes de modification en temps réel (confirmé utilisateur 01/08/2026)
  // - sans ça, une nouvelle demande soumise par un non-admin n'apparaissait
  // chez l'admin qu'après un changement de semaine (aucun rafraîchissement
  // automatique auparavant).
  useEffect(() => {
    const requestsChannel = supabase
      .channel("planning-change-requests")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "change_requests" },
        (payload: any) => {
          void refreshRequests()
          void refreshInbox()

          // Notification instantanée pour l'émetteur lors d'une réponse (UPDATE)
          if (payload.eventType === "UPDATE") {
            const oldRow = payload.old
            const newRow = payload.new
            const isMyRequest = newRow && newRow.requester_id === currentUserId
            const statusChanged = oldRow && newRow ? oldRow.status !== newRow.status : true

            if (isMyRequest && statusChanged && newRow.status !== "pending") {
              const statusLabel =
                newRow.status === "validated" || newRow.status === "approved"
                  ? "APPROUVÉE ✅"
                  : "REFUSÉE ❌"
              
              toast.success(
                `Réponse reçue ! Votre demande de remplacement pour ${newRow.row_key} le ${newRow.day_name} a été ${statusLabel}.`,
                {
                  duration: 8000,
                }
              )
            }
          }

          // Notification instantanée pour le destinataire lors d'une nouvelle demande (INSERT)
          if (payload.eventType === "INSERT") {
            const newRow = payload.new
            const isRecipient = newRow && doctorCode && newRow.requested_doctor?.toUpperCase() === doctorCode.toUpperCase()
            if (isRecipient) {
              toast.message("Demande de remplacement reçue 📩", {
                description: `${formatPersonLabel(newRow.current_doctor || "Admin")} sollicite votre remplacement pour ${newRow.row_key} le ${newRow.day_name}.`,
                duration: 8000,
              })
            }
          }
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(requestsChannel)
    }
  }, [supabase, currentUserId, doctorCode, refreshRequests, refreshInbox])

  // Présence temps réel : liste des utilisateurs actuellement connectés
  // (Supabase Realtime Presence), affichée dans le header - admin uniquement
  // (confirmé utilisateur 01/08/2026). Tous les comptes rejoignent le canal et
  // s'annoncent ; seul l'admin en affiche la liste.
  useEffect(() => {
    const presenceChannel = supabase.channel("planning-presence", {
      config: { presence: { key: currentUser || "unknown" } },
    })

    presenceChannel
      .on("presence", { event: "sync" }, () => {
        if (!isAdmin) return
        const state = presenceChannel.presenceState() as Record<string, Array<{ user?: string }>>
        const users = Object.values(state)
          .flat()
          .map((p) => p.user)
          .filter((u): u is string => Boolean(u))
        setConnectedUsers(Array.from(new Set(users)).sort())
      })
      .subscribe(async (status: string) => {
        if (status === "SUBSCRIBED") {
          await presenceChannel.track({ user: currentUser || "unknown", online_at: new Date().toISOString() })
        }
      })

    return () => {
      void supabase.removeChannel(presenceChannel)
    }
  }, [supabase, isAdmin, currentUser])

  // Gère le résultat de « Générer » : propositions pending + contraintes structurelles validées
  const handleGenerationComplete = async (schedule: ScheduleData, warnings: string[]) => {
    const currentWeekKey = formatWeekKey(currentDate)

    // Instantané d'avant génération - permet "Retour" sans valider (voir
    // handleDiscardProposals plus bas).
    setPreGenerationSnapshot((prev) => ({
      ...prev,
      [currentWeekKey]: fullSchedule[currentWeekKey],
    }))

    let mergedWeekSchedule = mergeSolverWeekIntoExisting(
      fullSchedule[currentWeekKey],
      schedule,
    )
    mergedWeekSchedule = applyStructuralConstraints(
      mergedWeekSchedule,
      currentWeekKey,
      vacations,
      {
        vacationsReady,
        previousSundayGuardDoctor,
      },
    )
    // Diversité Stress/Rééducation + priorité Cs PSS (demande utilisateur) :
    // corrige localement les propositions du solveur externe, qui ne
    // connaît pas ces règles fines. Ne touche jamais une case déjà remplie
    // manuellement (voir lib/clinical-rotation-diversity.ts).
    mergedWeekSchedule = applyClinicalRotationRules(
      openClearedCells(mergedWeekSchedule),
      currentWeekKey,
      vacations,
      buildPatternStatsFromFull(fullScheduleRef.current, currentWeekKey),
      { previousSundayGuardDoctor },
    )
    mergedWeekSchedule = settleClearedCells(fullSchedule[currentWeekKey], mergedWeekSchedule)

    const updatedFullSchedule = { ...fullSchedule, [currentWeekKey]: mergedWeekSchedule }
    setFullSchedule(updatedFullSchedule)

    try {
      await saveWeekOrThrow(currentWeekKey, mergedWeekSchedule, currentUser || "unknown", {
        source: "solver",
      })
    } catch (error) {
      toast.error("Les propositions ont été générées mais la sauvegarde a échoué. Réessayez.")
      console.error("[schedule-app] Échec de sauvegarde après génération:", error)
      return
    }

    // Combo : mémoriser qui a *réellement* la Garde Sam (espacement 15 j. solveur)
    if (isWomComboWeekend(currentWeekKey)) {
      void recordLastComboGardeFromSchedule(currentWeekKey, mergedWeekSchedule).catch((err) => {
        console.warn("[schedule-app] last_combo_garde:", err)
      })
    }

    setGeneratedScheduleWarnings(warnings)
    const propCount = countSolverProposalCells(mergedWeekSchedule)
    if (propCount > 0) {
      toast.success(
        `${propCount} proposition${propCount > 1 ? "s" : ""} générée${propCount > 1 ? "s" : ""} (violet « Prop. ») — à valider sur la vue Globale.`,
      )
    } else {
      toast.warning(
        "Génération terminée mais aucune proposition à valider sur les cases vides. Vérifiez les alertes du solveur.",
      )
    }
  }

  /**
   * Bouton "Retour" (confirmé utilisateur 31/07/2026) : restaure le planning
   * tel qu'il était juste avant "Générer", sans valider les propositions.
   * Les propositions ayant déjà été sauvegardées en base (handleGenerationComplete
   * sauvegarde immédiatement), il faut ré-écraser explicitement avec l'instantané.
   */
  const handleDiscardProposals = async (weekKeyToRevert: string) => {
    const snapshot = preGenerationSnapshot[weekKeyToRevert]
    if (!snapshot) return
    setFullSchedule((prev) => ({ ...prev, [weekKeyToRevert]: snapshot }))
    setPreGenerationSnapshot((prev) => {
      const next = { ...prev }
      delete next[weekKeyToRevert]
      return next
    })
    try {
      await saveWeekOrThrow(weekKeyToRevert, snapshot, currentUser || "unknown", {
        source: "revert",
      })
      toast.success("Retour effectué : propositions annulées, planning restauré.")
    } catch (error) {
      toast.error("Retour affiché localement mais la sauvegarde a échoué. Réessayez.")
      console.error("[schedule-app] Échec de sauvegarde après retour:", error)
    }
  }


  /**
   * « Générer le semestre » : même chaîne que le bouton Générer d'une semaine
   * (solveur → fusion non destructive → contraintes structurelles → rotations
   * cliniques → sauvegarde), appliquée semaine après semaine. Les semaines sont
   * enregistrées au fur et à mesure pour que le dimanche précédent, les repos de
   * nuit et l'équité tiennent compte des semaines déjà générées. Seules les
   * cases vides reçoivent des propositions « Prop. » (violet) : tout ce qui est
   * validé ou saisi à la main est conservé.
   */
  const generateSemesterWeek = async (
    wk: string,
  ): Promise<{ ok: boolean; proposals?: number; warnings?: string[]; error?: string; before?: ScheduleData }> => {
    if (!isAdmin) return { ok: false, error: "Admin requis" }
    const existing = fullScheduleRef.current[wk]
    const before = existing ? structuredClone(existing) : undefined
    try {
      const prevKey = previousIsoWeekKey(wk)
      const sunday = prevKey ? extractSundayNightGuardDoctor(fullScheduleRef.current[prevKey]) : null

      let start: ScheduleData = existing ?? generateWeekSchedule(wk, vacations)
      DAYS.forEach((d) => {
        if (!start["Notes du jour"]) start["Notes du jour"] = {}
        if (!start["Notes du jour"][d]) {
          start["Notes du jour"][d] = { value: [], type: "empty", status: "validated" }
        }
      })
      start = applyStructuralConstraints(start, wk, vacations, {
        vacationsReady,
        previousSundayGuardDoctor: sunday,
        isFreshWeek: !existing,
      })

      const weekNum = Number.parseInt(wk.split("-W")[1] || "1", 10)
      const overrides = toSolverWeekGenerationOverrides(defaultWeekGenerationParams(weekNum))
      const result = await generateGuardsViaAPI(
        mondayOfWeekKey(wk),
        vacations,
        "ROTATION",
        undefined,
        overrides,
        start,
      )
      if (!result.success || !result.schedule) {
        return { ok: false, error: result.error || "Aucun planning renvoyé par le solveur", before }
      }

      let merged = mergeSolverWeekIntoExisting(existing, result.schedule)
      merged = applyStructuralConstraints(merged, wk, vacations, {
        vacationsReady,
        previousSundayGuardDoctor: sunday,
        isFreshWeek: !existing,
      })
      merged = applyClinicalRotationRules(openClearedCells(merged), wk, vacations, buildPatternStatsFromFull(fullScheduleRef.current, wk), {
        previousSundayGuardDoctor: sunday,
      })
      merged = settleClearedCells(existing, merged)

      const saved = await saveScheduleToDb(wk, merged, currentUser || "unknown", { source: "solver" })
      if (saved?.error) return { ok: false, error: saved.error, before }

      fullScheduleRef.current = { ...fullScheduleRef.current, [wk]: merged }
      setFullSchedule((prev) => ({ ...prev, [wk]: merged }))
      if (isWomComboWeekend(wk)) {
        void recordLastComboGardeFromSchedule(wk, merged).catch(() => {})
      }
      return {
        ok: true,
        proposals: countSolverProposalCells(merged),
        warnings: (result.warnings as string[] | undefined) ?? [],
        before,
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Erreur inconnue", before }
    }
  }

  /**
   * « Effacer les propositions du semestre » (rubrique Projection) : même effet que le bouton
   * « Effacer propositions » sur chacune des semaines données — seules les propositions
   * (cases violettes) partent ; saisies manuelles, cases validées et contraintes restent.
   */
  const clearSemesterProposals = async (
    weekKeys: string[],
  ): Promise<{ cleared: number; weeks: number; failed: number }> => {
    let cleared = 0
    let weeks = 0
    let failed = 0
    for (const wk of weekKeys) {
      const current = fullScheduleRef.current[wk]
      if (!current) continue
      const { schedule: stripped, cleared: n } = clearSolverProposals(current)
      if (n === 0) continue
      const prevKey = previousIsoWeekKey(wk)
      const next = applyStructuralConstraints(stripped, wk, vacations, {
        vacationsReady,
        previousSundayGuardDoctor: prevKey ? extractSundayNightGuardDoctor(fullScheduleRef.current[prevKey]) : null,
        isFreshWeek: false,
      })
      const res = await saveScheduleToDb(wk, next, currentUser || "unknown", { source: "revert" })
      if (res?.error) {
        failed++
        continue
      }
      fullScheduleRef.current = { ...fullScheduleRef.current, [wk]: next }
      setFullSchedule((prev) => ({ ...prev, [wk]: next }))
      setPreGenerationSnapshot((prev) => {
        if (!(wk in prev)) return prev
        const copy = { ...prev }
        delete copy[wk]
        return copy
      })
      cleared += n
      weeks++
    }
    return { cleared, weeks, failed }
  }

  /** Restaure l'état d'avant « Générer le semestre » pour les semaines données. */
  const restoreSemesterWeeks = async (
    snapshots: Record<string, ScheduleData | undefined>,
  ): Promise<{ restored: number; failed: number }> => {
    let restored = 0
    let failed = 0
    for (const [wk, snap] of Object.entries(snapshots)) {
      // Semaine sans état antérieur : on la ramène au squelette (propositions retirées)
      const target = snap ?? clearSolverProposals(fullScheduleRef.current[wk] ?? {}).schedule
      const res = await saveScheduleToDb(wk, target, currentUser || "unknown", { source: "revert" })
      if (res?.error) {
        failed++
        continue
      }
      fullScheduleRef.current = { ...fullScheduleRef.current, [wk]: target }
      setFullSchedule((prev) => ({ ...prev, [wk]: target }))
      restored++
    }
    return { restored, failed }
  }

  // Planning affiché = données + contraintes structurelles (sans passer par Générer)
  const schedule = useMemo(() => {
    let scheduleToUse: ScheduleData

    if (!fullSchedule[weekKey]) {
      const generated = generateWeekSchedule(weekKey, vacations)
      DAYS.forEach((day) => {
        if (!generated["Notes du jour"][day]) {
          generated["Notes du jour"][day] = { value: [], type: "empty", status: "validated" }
        }
      })
      scheduleToUse = generated
    } else {
      scheduleToUse = fullSchedule[weekKey]
    }

    return applyStructuralConstraints(scheduleToUse, weekKey, vacations, {
      vacationsReady,
      previousSundayGuardDoctor,
      isFreshWeek: !fullSchedule[weekKey],
    })
  }, [fullSchedule, weekKey, vacations, vacationsReady, previousSundayGuardDoctor, nctCalendar, atlNightCalendar])

  // Incohérences (nuits consécutives, créneau déjà pris, case fermée…) : même validation que la
  // saisie manuelle, calculée une fois par planning affiché (grille, tableau de bord, notifications).
  const ruleConflicts = useMemo(
    () => computeRuleConflicts(schedule, weekKey, vacations, { previousSundayGuardDoctor }),
    [schedule, weekKey, vacations, previousSundayGuardDoctor],
  )
  /** Semaines enregistrées, avec la semaine affichée telle qu'elle est à l'écran. */
  const displayedFullSchedule = useMemo(() => ({ ...fullSchedule, [weekKey]: schedule }), [fullSchedule, weekKey, schedule])
  // Case demandée depuis la recherche ou une alerte : amenée à l'écran et signalée brièvement
  useEffect(() => {
    if (!reveal || activeTab !== "all") return
    const sel = `[data-row="${reveal.row}"]${reveal.day ? `[data-day="${reveal.day}"]` : ""}`
    const cells = gridRef.current?.querySelectorAll<HTMLElement>(sel)
    cells?.[0]?.scrollIntoView({ block: "center", inline: "nearest" })
    cells?.forEach((c) => {
      c.classList.remove("cell-flash")
      void c.offsetWidth
      c.classList.add("cell-flash")
    })
    setReveal(null)
  }, [reveal, activeTab])
  const planningConflicts = useMemo(
    // Avant l'arrivée des congés, la réparation automatique n'est pas passée : fausses alertes
    () => (vacationsReady ? listConflicts(schedule, weekKey, vacations, ruleConflicts) : []),
    [schedule, weekKey, vacations, ruleConflicts, vacationsReady],
  )

  // Persiste les contraintes quand la semaine ou les congés changent (debounce court)
  // → toutes les semaines déjà en mémoire + la semaine affichée (répercussion immédiate CRUD)
  const constraintsPersistGenRef = React.useRef(0)
  const weekLoaded = Boolean(fullSchedule[weekKey])
  const vacationsSig = useMemo(
    () =>
      vacations
        .map((v) => `${v.id}:${v.doctor_id}:${v.start_date}:${v.end_date}`)
        .sort()
        .join("|"),
    [vacations],
  )

  useEffect(() => {
    if (!vacationsReady || !nctReady) return
    const gen = ++constraintsPersistGenRef.current
    const timer = window.setTimeout(() => {
      void (async () => {
        if (gen !== constraintsPersistGenRef.current) return
        try {
          const weekKeys = new Set<string>(
            Object.keys(fullSchedule).filter((k) => /-W\d{2}$/.test(k)),
          )
          weekKeys.add(weekKey)

          // Cette tâche dure plusieurs secondes (une sauvegarde par semaine). Chaque semaine est
          // relue juste avant d'être traitée : une copie prise au départ écrasait sans message
          // une modification faite entre-temps.
          const updated = new Map<string, { source: ScheduleData | undefined; injected: ScheduleData }>()
          const latest = (wk: string): ScheduleData | undefined => {
            const current = fullScheduleRef.current[wk]
            const done = updated.get(wk)
            return done && done.source === current ? done.injected : current
          }

          for (const wk of weekKeys) {
            if (gen !== constraintsPersistGenRef.current) return
            const source = latest(wk)
            const base = source
              ? structuredClone(source)
              : generateWeekSchedule(wk, vacations)
            DAYS.forEach((day) => {
              if (!base["Notes du jour"]?.[day]) {
                if (!base["Notes du jour"]) base["Notes du jour"] = {}
                base["Notes du jour"][day] = { value: [], type: "empty", status: "validated" }
              }
            })
            const prevKey = previousIsoWeekKey(wk)
            const sundayDoc =
              wk === weekKey
                ? previousSundayGuardDoctor
                : prevKey
                  ? extractSundayNightGuardDoctor(latest(prevKey))
                  : null
            const injected = applyStructuralConstraints(base, wk, vacations, {
              vacationsReady: true,
              previousSundayGuardDoctor: sundayDoc,
              isFreshWeek: !source,
            })
            if (!schedulesDiffer(source, injected)) continue

            updated.set(wk, { source, injected })
            await saveWeekOrThrow(wk, injected, currentUser || "system", {
              source: "constraints",
            })
          }

          if (updated.size > 0 && gen === constraintsPersistGenRef.current) {
            setFullSchedule((prev) => {
              const next = { ...prev }
              for (const [wk, { source, injected }] of updated) {
                if (prev[wk] === source) next[wk] = injected
              }
              return next
            })
          }
        } catch (error) {
          console.warn("[schedule-app] Persistance contraintes structurelles ignorée:", error)
        }
      })()
    }, 150)

    return () => {
      window.clearTimeout(timer)
    }
    // Pas de dépendance à l’identité de fullSchedule (évite courses à l’ajout congés)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekKey, vacationsSig, weekLoaded, currentUser, vacationsReady, previousSundayGuardDoctor, nctReady, nctCalendar, atlNightCalendar])

  const openWorkloadStats = () => {
    setShowWorkloadStats(true)
  }

  // Update full schedule when local schedule changes
  /**
   * Applique un nouveau calendrier NCT : mémoire + base, puis nettoie les
   * semaines dont une date a été supprimée (les dates ajoutées / réaffectées
   * sont injectées par applyStructuralConstraints). `null` = calendrier par défaut.
   */
  const commitNctCalendar = async (
    nextList: NctEntry[] | null,
  ): Promise<{ ok: boolean; error?: string }> => {
    const prev = nctCalendar
    const res = await saveNctCalendar(nextList)
    if (!res.success || !res.calendar) {
      return { ok: false, error: res.error || "Échec de l'enregistrement du calendrier NCT" }
    }
    const next = res.calendar
    setNctCalendar(next)
    setNctCalendarState(next)

    const { removed } = diffNctCalendars(prev, next)
    if (removed.length > 0) {
      let nextFull: FullSchedule = { ...fullSchedule }
      const touched = new Set<string>()
      for (const entry of removed) {
        const wk = weekKeyFromIsoDate(entry.date)
        const day = dayNameFromIsoDateLocal(entry.date)
        const cell = nextFull[wk]?.["Hors site - NCT"]?.[day]
        if (!cell || (cell.value || []).length === 0) continue
        nextFull = {
          ...nextFull,
          [wk]: {
            ...nextFull[wk],
            "Hors site - NCT": {
              ...nextFull[wk]["Hors site - NCT"],
              [day]: { ...cell, value: [], type: "empty", status: "validated" },
            },
          },
        }
        touched.add(wk)
      }
      if (touched.size > 0) {
        setFullSchedule(nextFull)
        try {
          for (const wk of touched) {
            await saveWeekOrThrow(wk, nextFull[wk], currentUser || "unknown", { source: "constraints" })
          }
        } catch (err) {
          console.error("[nct] nettoyage des semaines en échec:", err)
          toast.error("Calendrier NCT enregistré mais le nettoyage de certaines semaines a échoué.")
        }
      }
    }
    toast.success("Calendrier NCT enregistré")
    return { ok: true }
  }

  /**
   * Enregistre le calendrier ATL Nuit. Les dates ajoutées / réaffectées sont posées dans le
   * planning par applyStructuralConstraints ; une date retirée vide la case correspondante
   * (déjà chargée) pour qu'elle puisse être reproposée.
   */
  const commitAtlNightCalendar = async (
    nextList: AtlNightEntry[],
  ): Promise<{ ok: boolean; error?: string }> => {
    const prev = atlNightCalendar
    const res = await saveAtlNightCalendar(nextList)
    if (!res.success || !res.calendar) {
      return { ok: false, error: res.error || "Échec de l'enregistrement du calendrier des astreintes de nuit" }
    }
    const next = res.calendar
    setAtlNightCalendar(next)
    setAtlNightCalendarState(next)

    const nextDates = new Set(next.map((e) => e.date))
    const removed = prev.filter((e) => !nextDates.has(e.date))
    if (removed.length > 0) {
      let nextFull: FullSchedule = { ...fullSchedule }
      const touched = new Set<string>()
      for (const entry of removed) {
        const wk = isoWeekKeyOfDate(entry.date)
        const day = dayNameOfDate(entry.date)
        const cell = nextFull[wk]?.[ATL_NIGHT_ROW]?.[day]
        if (!cell || (cell.value || []).length === 0) continue
        nextFull = {
          ...nextFull,
          [wk]: {
            ...nextFull[wk],
            [ATL_NIGHT_ROW]: {
              ...nextFull[wk][ATL_NIGHT_ROW],
              [day]: { ...cell, value: [], type: "empty", status: "validated", manualAssignment: false },
            },
          },
        }
        touched.add(wk)
      }
      // Le serveur a déjà vidé ces cases en base (saveAtlNightCalendar) : mise à jour de l'affichage seulement
      if (touched.size > 0) setFullSchedule(nextFull)
    }
    toast.success("Calendrier des astreintes de nuit enregistré")
    return { ok: true }
  }

  /** Médecin posé dans le planning (semaines chargées) pour la nuit ATL d'une date. */
  const atlNightPlanningValue = useMemo(() => {
    // Semaines jamais enregistrées : planning type de la semaine (roulement, contraintes)
    const generated = new Map<string, ScheduleData>()
    return (date: string): string | null => {
      const wk = isoWeekKeyOfDate(date)
      const day = dayNameOfDate(date)
      let week: ScheduleData | undefined = fullSchedule[wk]
      if (!week) {
        if (!generated.has(wk)) {
          generated.set(
            wk,
            applyStructuralConstraints(generateWeekSchedule(wk, vacations), wk, vacations, {
              vacationsReady,
              isFreshWeek: true,
            }),
          )
        }
        week = generated.get(wk)
      }
      const v = (week?.[ATL_NIGHT_ROW]?.[day]?.value || []) as string[]
      return v.find((d) => (ATL_NIGHT_DOCTORS as readonly string[]).includes(d)) ?? null
    }
  }, [fullSchedule, vacations, vacationsReady])

  /** Remplissage auto d'un mois du calendrier (roulement, ATL Midi → nuit, équité). */
  const atlNightAutoFill = useCallback(
    (draft: AtlNightEntry[], year: number, month0: number): AtlNightEntry[] =>
      autoFillAtlNightMonth(
        draft,
        year,
        month0,
        (date) => ({
          schedule: fullSchedule[isoWeekKeyOfDate(date)],
          vacations,
        }),
        // Équité W/M/O sur les 26 semaines de planning précédant le mois
        countAtlNightsInSchedules(
          Object.entries(fullSchedule)
            .filter(([wk]) => /-W\d{2}$/.test(wk) && wk < isoWeekKeyOfDate(`${year}-${String(month0 + 1).padStart(2, "0")}-01`))
            .sort(([a], [b]) => (a < b ? 1 : -1))
            .slice(0, 26)
            .map(([, sch]) => sch),
        ),
        // Astreintes posées à la main dans le planning : jamais modifiées
        (date) => {
          const cell = fullSchedule[isoWeekKeyOfDate(date)]?.[ATL_NIGHT_ROW]?.[dayNameOfDate(date)]
          if (!cell?.manualAssignment) return null
          const v = (cell.value || []) as string[]
          return v.find((d) => (ATL_NIGHT_DOCTORS as readonly string[]).includes(d)) ?? null
        },
      ),
    [fullSchedule, vacations],
  )

  /**
   * « Gardes WE » : pose les initiales d'une garde (Matin / Nuit) sur une
   * date quelconque (samedi, dimanche, férié), dans la bonne semaine — sans
   * demande ni validation intermédiaire. Mêmes effets que l'édition d'une case :
   * saisie admin protégée des remplissages automatiques (`manualAssignment`),
   * ½ off de récupération après une Garde Nuit recalculé.
   */
  const fullScheduleRef = React.useRef(fullSchedule)
  useEffect(() => {
    fullScheduleRef.current = fullSchedule
  }, [fullSchedule])

  const setGuardAssignment = async (
    date: string,
    row: "Garde Matin" | "Garde Nuit",
    doctors: string[],
  ): Promise<boolean> => {
    if (!isAdmin) return false
    const wk = weekKeyFromIsoDate(date)
    const day = dayNameFromIsoDateLocal(date)
    const current = fullScheduleRef.current
    const base: ScheduleData = structuredClone(current[wk] ?? generateWeekSchedule(wk, vacations))
    DAYS.forEach((d) => {
      if (!base["Notes du jour"]?.[d]) {
        if (!base["Notes du jour"]) base["Notes du jour"] = {}
        base["Notes du jour"][d] = { value: [], type: "empty", status: "validated" }
      }
    })
    const prevCell: CellData = base[row]?.[day] ?? { value: [], type: "empty", status: "validated" }
    const newStatus = adminEditsAreValidated(currentUser) ? "validated" : "pending"
    const nextCell: CellData = noteRemovedDoctors(prevCell, {
      ...prevCell,
      value: doctors,
      type: doctors.length ? "doctor" : "empty",
      status: newStatus,
      remplacant: prevCell.remplacant && doctors.includes(prevCell.remplacant) ? prevCell.remplacant : undefined,
      // Saisie admin : protégée des remplissages ; case vidée : seul « Générer » peut y proposer
      manualAssignment: doctors.length > 0,
      manuallyCleared: doctors.length === 0,
      request:
        newStatus === "pending"
          ? { requester: currentUser, status: "pending", timestamp: Date.now() }
          : undefined,
    })
    let nextWeek: ScheduleData = { ...base, [row]: { ...(base[row] || {}), [day]: nextCell } }
    const updates: Array<{ weekKey: string; data: ScheduleData; source: ScheduleSaveSource }> = []

    if (row === "Garde Nuit") {
      const prevNight = (prevCell.value || []).filter(isListedDoctor).join("|")
      const nextNight = doctors.filter(isListedDoctor).join("|")
      if (prevNight !== nextNight) {
        if (day === "DIMANCHE") {
          const nextWk = nextIsoWeekKey(wk)
          if (nextWk) {
            const nextWeekBase = current[nextWk] || generateWeekSchedule(nextWk, vacations)
            updates.push({
              weekKey: nextWk,
              data: placeMondayRecoveryFromSundayNight(
                structuredClone(nextWeekBase),
                nightGuardDoctorsOnDay(nextWeek, "DIMANCHE"),
              ),
              source: "constraints",
            })
          }
        } else {
          nextWeek = syncRecoveryOffsAfterNightGuardChange(nextWeek, day)
        }
      }
    }
    updates.unshift({ weekKey: wk, data: nextWeek, source: "ui" })

    setFullSchedule((prev) => {
      const next = { ...prev }
      for (const u of updates) next[u.weekKey] = u.data
      return next
    })
    try {
      for (const u of updates) {
        const result = await saveScheduleToDb(u.weekKey, u.data, currentUser || "unknown", { source: u.source })
        if (result?.error) throw new Error(result.error)
      }
      return true
    } catch (error) {
      console.error("[schedule-app] Choix de garde non enregistré:", error)
      toast.error("Échec de l'enregistrement de la garde. Réessayez.")
      return false
    }
  }

  const updateSchedule = async (
    newSchedule: ScheduleData,
    source: ScheduleSaveSource = "ui",
  ) => {
    setFullSchedule((prev) => ({ ...prev, [weekKey]: newSchedule }))

    try {
      // saveScheduleToDb historise + synchronise le blob full_schedule
      const result = await saveScheduleToDb(weekKey, newSchedule, currentUser || "unknown", { source })
      if (result?.error) {
        console.error("[app] Failed to save to Supabase:", result.error)
        toast.error(`Échec de l'enregistrement : ${result.error}`)
        return
      }
      toast.success("Planning enregistré")
    } catch (error) {
      console.error("[app] Failed to save to Supabase:", error)
      // Action serveur injoignable (réseau, ancienne version de l'app en cache…)
      toast.error("Échec de l'enregistrement du planning — rechargez l'application et réessayez")
    }
  }

  const openHistoryPanel = async () => {
    setShowHistory(true)
    setHistoryLoading(true)
    try {
      const res = await getScheduleHistory(weekKey, 50)
      if (!res.success) {
        toast.error(res.error || "Impossible de charger l'historique")
        setHistoryRows([])
      } else {
        setHistoryRows(res.rows)
      }
    } finally {
      setHistoryLoading(false)
    }
  }

  const exportWeekPdf = async () => {
    if (isExportingPdf) return
    setIsExportingPdf(true)
    try {
      // Génération navigateur : évite le 413 Vercel (cookies auth trop volumineux sur GET API).
      // pdf-lib + polices : chargés au premier export seulement
      const { downloadPlanningPdf } = await import("@/lib/download-planning-pdf")
      await downloadPlanningPdf(weekKey, schedule, { isBlocked: isCellBlocked })
      toast.success("PDF exporté")
    } catch (err) {
      console.error("[exportWeekPdf]", err)
      toast.error("Échec de l'export PDF")
    } finally {
      setIsExportingPdf(false)
    }
  }

  const currentDayIndex = (currentDate.getDay() + 6) % 7 // 0 = Monday

  // Note privée admin -> médecin : récupération pour le jour affiché
  // (confirmé utilisateur 01/08/2026) - non-admin uniquement, la note leur
  // est destinée personnellement.
  useEffect(() => {
    if (isAdmin) return
    const dateStr = dateStrForWeekDay(weekKey, DAYS[currentDayIndex])
    if (!dateStr) return
    let cancelled = false
    getMyPrivateNote(dateStr).then((note) => {
      if (!cancelled) setMyPrivateNote(note?.note_text || "")
    })
    return () => {
      cancelled = true
    }
  }, [isAdmin, weekKey, currentDayIndex])

  // Chargement des notes privées pour l'administrateur
  useEffect(() => {
    if (!isAdmin || !showRequests) return
    const dateStr = dateStrForWeekDay(weekKey, DAYS[currentDayIndex])
    if (!dateStr) return
    let cancelled = false
    getAllPrivateNotesForDate(dateStr)
      .then((notes) => {
        if (!cancelled) setPrivateNotesList(notes || [])
      })
      .catch(console.error)
    return () => {
      cancelled = true
    }
  }, [isAdmin, showRequests, weekKey, currentDayIndex])

  // Discussion médecin -> admin : chargement à l'ouverture du panneau Messagerie
  useEffect(() => {
    if (!showRequests || requestsTab !== "messages") return
    let cancelled = false
    if (isAdmin) {
      getMyReceivedDoctorMessages()
        .then((msgs) => {
          if (!cancelled) setAllDoctorMessages(msgs || [])
        })
        .catch(console.error)
      void markDoctorMessagesRead().then(() => refreshInbox())
    } else {
      getMyDoctorMessages()
        .then((msgs) => {
          if (!cancelled) setDoctorMessages(msgs || [])
        })
        .catch(console.error)
    }
    return () => {
      cancelled = true
    }
  }, [isAdmin, showRequests, requestsTab, refreshInbox])

  const sendNewDoctorMessage = async () => {
    const text = newDoctorMessageText.trim()
    if (!text || !newDoctorMessageTarget || sendingDoctorMessage) return
    setSendingDoctorMessage(true)
    try {
      const result = await sendDoctorMessage(text, newDoctorMessageTarget)
      if (result.success) {
        setNewDoctorMessageText("")
        const msgs = await getMyDoctorMessages()
        setDoctorMessages(msgs || [])
        toast.success(`Message privé envoyé à ${formatPersonLabel(newDoctorMessageTarget)}`)
      } else {
        toast.error(result.error || "Échec de l'envoi du message")
      }
    } finally {
      setSendingDoctorMessage(false)
    }
  }

  const removeDoctorMessageItem = async (id: string) => {
    const result = await deleteDoctorMessage(id)
    if (!result.success) {
      toast.error("Échec de la suppression du message")
      return
    }
    if (isAdmin) {
      const msgs = await getMyReceivedDoctorMessages()
      setAllDoctorMessages(msgs || [])
    } else {
      const msgs = await getMyDoctorMessages()
      setDoctorMessages(msgs || [])
    }
  }

  // Demandes de congés : chargement à l'ouverture du panneau Messagerie
  useEffect(() => {
    if (!showRequests || requestsTab !== "conges") return
    let cancelled = false
    if (isAdmin) {
      getAllVacationRequests()
        .then((reqs) => {
          if (!cancelled) setAllVacationRequests(reqs || [])
        })
        .catch(console.error)
    } else {
      getMyVacationRequests()
        .then((reqs) => {
          if (!cancelled) setMyVacationRequests(reqs || [])
        })
        .catch(console.error)
    }
    return () => {
      cancelled = true
    }
  }, [isAdmin, showRequests, requestsTab])

  // Chargement léger du compteur admin (pastille) dès l'ouverture du panneau,
  // même si l'onglet Congés n'est pas encore sélectionné.
  useEffect(() => {
    if (!isAdmin || !showRequests) return
    let cancelled = false
    getAllVacationRequests()
      .then((reqs) => {
        if (!cancelled) setAllVacationRequests(reqs || [])
      })
      .catch(console.error)
    return () => {
      cancelled = true
    }
  }, [isAdmin, showRequests])

  const submitNewVacationRequest = async (startDate: string, endDate: string, reason: string) => {
    const result = await submitVacationRequest(startDate, endDate, reason)
    if (result.success) {
      const reqs = await getMyVacationRequests()
      setMyVacationRequests(reqs || [])
      toast.success("Demande de congé envoyée à l'administration")
    } else {
      toast.error(result.error || "Échec de l'envoi de la demande")
    }
  }

  const cancelMyVacationRequest = async (id: string) => {
    const result = await cancelVacationRequest(id)
    if (!result.success) {
      toast.error(result.error || "Échec de l'annulation")
      return
    }
    const reqs = await getMyVacationRequests()
    setMyVacationRequests(reqs || [])
  }

  /**
   * Congé validé : exécuté tout de suite sur le planning, sans recharger la page.
   * Les semaines déjà chargées qui recoupent la période repassent par
   * `applyStructuralConstraints` avec le nouveau congé (ligne Congés, retrait des
   * affectations impossibles, ½ off, récupération après garde…), puis sont
   * enregistrées. Renvoie les affectations retirées, à signaler à l'admin.
   */
  const applyApprovedVacation = async (
    request: VacationRequest,
    freshVacations: DoctorVacation[],
  ): Promise<{ weeks: number; removed: RemovedAssignment[] }> => {
    const current = fullScheduleRef.current
    const impacted = Object.keys(current)
      .filter((k) => /-W\d{2}$/.test(k))
      .filter((wk) => {
        const monday = dateStrForWeekDay(wk, "LUNDI")
        const sunday = dateStrForWeekDay(wk, "DIMANCHE")
        return Boolean(monday && sunday && weekOverlapsRange(monday, sunday, request.start_date, request.end_date))
      })
      .sort()

    const next: FullSchedule = { ...current }
    const removed: RemovedAssignment[] = []
    const changed: string[] = []
    for (const wk of impacted) {
      const before = current[wk]
      const prevKey = previousIsoWeekKey(wk)
      const sundayDoc = prevKey ? extractSundayNightGuardDoctor(next[prevKey]) : null
      const after = applyStructuralConstraints(structuredClone(before), wk, freshVacations, {
        vacationsReady: true,
        previousSundayGuardDoctor: sundayDoc,
        isFreshWeek: false,
      })
      removed.push(...listRemovedAssignments(before, after, request.doctor_code, wk))
      if (schedulesDiffer(before, after)) {
        next[wk] = after
        changed.push(wk)
      }
    }

    if (changed.length > 0) {
      setFullSchedule(next)
      try {
        for (const wk of changed) {
          await saveWeekOrThrow(wk, next[wk], currentUser || "unknown", { source: "constraints" })
        }
      } catch (err) {
        console.error("[vacation] enregistrement du planning après congé:", err)
        toast.error("Congé validé, mais l'enregistrement de certaines semaines a échoué. Rechargez la page.")
      }
    }
    return { weeks: changed.length, removed }
  }

  const decideOnVacationRequest = async (id: string, decision: "approved" | "rejected") => {
    const request = allVacationRequests.find((r) => r.id === id)
    const result = await decideVacationRequest(id, decision)
    if (!result.success) {
      toast.error(result.error || "Échec du traitement de la demande")
      return
    }
    const reqs = await getAllVacationRequests()
    setAllVacationRequests(reqs || [])
    void refreshInbox()
    if (decision !== "approved") {
      toast.success("Demande refusée")
      return
    }
    if (!request) {
      toast.success("Congé validé")
      await loadVacations()
      return
    }

    // 1) Congés à jour (la ligne Congés se reconstruit depuis cette liste)
    const fresh = await loadVacations()
    // 2) Exécution sur le planning avec réarrangement des contraintes
    const { weeks, removed } = await applyApprovedVacation(request, fresh)

    toast.success(
      `Congé de ${formatPersonLabel(request.doctor_code)} validé et appliqué` +
        (weeks > 0 ? ` (${weeks} semaine${weeks > 1 ? "s" : ""} mise${weeks > 1 ? "s" : ""} à jour)` : ""),
    )
    if (removed.length > 0) {
      const lines = removed.slice(0, 5).map((r) => {
        const iso = dateStrForWeekDay(r.weekKey, r.day)
        const date = iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : r.day.toLowerCase()
        return `${r.row} (${date})`
      })
      toast.warning(
        `${removed.length} affectation${removed.length > 1 ? "s" : ""} de ${formatPersonLabel(request.doctor_code)} retirée${removed.length > 1 ? "s" : ""} du planning`,
        {
          description: `${lines.join(", ")}${removed.length > lines.length ? "…" : ""}. Relancez « Générer » ou saisissez un remplaçant.`,
          duration: 20000,
        },
      )
    }
  }

  const getTaskSortOrder = (activity: string) => {
    if (activity.includes("Matin")) return 1
    if (activity.includes("Apm") || activity.includes("Après-midi")) return 2
    // Entrées and Pré-op treated as "Fin d'après midi" -> 3
    if (activity.includes("Entrées") || activity.includes("Pré-op")) return 3
    if (activity.includes("Soir") || activity.includes("Nuit")) return 4
    return 5 // Fallback
  }

  const getAllTasksForDay = (day: string) => {
    return Object.entries(schedule)
      .filter(([_, rowData]) => rowData[day]?.value.length > 0 && rowData[day]?.type !== "empty")
      .map(([rowKey, rowData]) => ({
        activity: rowKey,
        doctors: rowData[day].value,
        status: rowData[day].status,
        isSolverProposal: isSolverProposalCell(rowKey, rowData[day]),
      }))
      .sort((a, b) => getTaskSortOrder(a.activity) - getTaskSortOrder(b.activity)) // Added sorting
  }

  const solverProposalCount = useMemo(() => {
    if (!schedule) return 0
    let n = 0
    for (const [rowKey, days] of Object.entries(schedule)) {
      for (const cell of Object.values(days || {})) {
        if (isSolverProposalCell(rowKey, cell) && (cell.value?.length || 0) > 0) n++
      }
    }
    return n
  }, [schedule])

  /**
   * Bouton « Effacer les propositions » : retire toutes les propositions du
   * solveur (cases violettes « Prop. ») de la semaine affichée pour pouvoir
   * relancer « Générer ». Contrairement à « Retour » (restauration de
   * l'instantané d'avant génération), les saisies manuelles faites depuis, les
   * cases validées et les contraintes structurelles sont conservées.
   */
  const handleClearProposals = async () => {
    if (!isAdmin || !schedule) return
    const wk = weekKey
    const { schedule: stripped, cleared } = clearSolverProposals(schedule)
    if (cleared === 0) {
      toast.info("Aucune proposition à effacer sur cette semaine.")
      return
    }
    // Les contraintes structurelles repeuplent ce qui leur revient (rotation
    // LFB, CH, couplages gardes/ATL…) en cases validées.
    const next = applyStructuralConstraints(stripped, wk, vacations, {
      vacationsReady,
      previousSundayGuardDoctor,
    })
    setFullSchedule((prev) => ({ ...prev, [wk]: next }))
    // « Retour » n'a plus de sens : l'instantané d'avant génération est périmé.
    setPreGenerationSnapshot((prev) => {
      const copy = { ...prev }
      delete copy[wk]
      return copy
    })
    try {
      const res = await saveScheduleToDb(wk, next, currentUser || "unknown", { source: "revert" })
      if (res?.error) throw new Error(res.error)
      toast.success(
        `${cleared} proposition${cleared > 1 ? "s" : ""} effacée${cleared > 1 ? "s" : ""} — vous pouvez relancer « Générer ».`,
      )
    } catch (error) {
      toast.error("Propositions effacées à l'écran mais la sauvegarde a échoué. Réessayez.")
      console.error("[schedule-app] Échec de sauvegarde après effacement des propositions:", error)
    }
  }

  /**
   * Bouton « Effacer propositions » — **toujours présent** dans « Outils » pour
   * l'admin (grisé, avec explication, quand il n'y a aucune case violette à
   * effacer : un bouton qui apparaît et disparaît donne l'impression qu'il a été
   * retiré). En vue Globale barre repliée (téléphone), il est aussi rendu à côté
   * d'« Outils » dès qu'il y a au moins une proposition. Libellé court sous `md`.
   */
  const hasSolverProposals = solverProposalCount > 0
  const clearProposalsButton = isAdmin ? (
    <Button
      variant="outline"
      size="sm"
      className={cn(
        "h-7 shrink-0 border-violet-300 bg-violet-50 px-2 text-[11px] font-semibold !text-violet-900 hover:bg-violet-100 hover:!text-violet-900",
        !hasSolverProposals && "opacity-60",
      )}
      // `aria-disabled` plutôt que `disabled` : sur tablette un bouton désactivé
      // ne réagit pas ; le clic affiche « Aucune proposition à effacer ».
      aria-disabled={!hasSolverProposals}
      onClick={() => void handleClearProposals()}
      title={
        hasSolverProposals
          ? "Effacer toutes les propositions du solveur (cases violettes) de la semaine, sans toucher aux saisies manuelles ni aux contraintes habituelles, puis relancer Générer"
          : "Aucune proposition du solveur à effacer sur cette semaine (cases violettes « Prop. »)"
      }
      aria-label={
        hasSolverProposals
          ? `Effacer les ${solverProposalCount} propositions du solveur`
          : "Effacer les propositions du solveur (aucune sur cette semaine)"
      }
    >
      <Eraser className="mr-1 h-3.5 w-3.5 shrink-0 !text-violet-900" strokeWidth={2.25} />
      <span className="md:hidden">Effacer{hasSolverProposals ? ` (${solverProposalCount})` : ""}</span>
      <span className="hidden md:inline">
        Effacer propositions{hasSolverProposals ? ` (${solverProposalCount})` : ""}
      </span>
    </Button>
  ) : null

  const getUserTasks = (day: string) => {
    if (!doctorCode) return []
    return Object.entries(schedule)
      .filter(([_, rowData]) => rowData[day]?.value.includes(doctorCode))
      .map(([rowKey, _]) => ({ rowKey })) // mapping to object to allow sorting
      .sort((a, b) => getTaskSortOrder(a.rowKey) - getTaskSortOrder(b.rowKey))
      .map((item) => item.rowKey)
  }

  const handleCellClick = (rowKey: string, day: string) => {
    if (isCellBlocked(rowKey, day)) return
    // Case fermée temporairement : seul l'admin l'ouvre (pour la rouvrir)
    if (!isAdmin && schedule?.[rowKey]?.[day]?.closed) {
      toast.info("Case fermée temporairement")
      return
    }

    if (!isAdmin) {
      const cellValues = schedule?.[rowKey]?.[day]?.value || []
      const isTenant = Boolean(doctorCode && cellValues.includes(doctorCode))
      if (!isTenant) {
        toast.error("Seul le médecin occupant la case (locataire) peut en demander le changement.")
        return
      }
    }

    setRemplacantInput("")
    setSelectedCell({ row: rowKey, day })
  }

  /** Mise à jour immuable d’une cellule (évite les mutations partagées avec fullSchedule). */
  /**
   * Change le créneau d'une case hors site et applique la conséquence tout de
   * suite : passer à « Journée » retire les vacations de la demi-journée
   * nouvellement couverte, passer à « Matin » ou « Après-midi » libère l'autre.
   * Gardes et astreintes ne sont jamais retirées en silence — elles sont
   * signalées pour que l'admin tranche.
   */
  const changeOffSiteSlot = (slot: OffSiteSlot) => {
    if (!isAdmin || !selectedCell || !schedule) return
    const { row, day } = selectedCell
    const cell = schedule[row]?.[day]
    if (!cell) return

    const withSlot: ScheduleData = {
      ...schedule,
      [row]: { ...schedule[row], [day]: { ...cell, offSiteSlot: slot } },
    }
    const { next, removed, conflicts } = applyOffSiteSlotRestriction(withSlot, row, day)

    void updateSchedule(next)

    if (removed.length > 0) {
      const detail = removed.map((x) => `${x.doctor} — ${x.row}`).join(", ")
      toast.info(`Créneau ${OFF_SITE_SLOT_LABELS[slot].toLowerCase()} : retiré de ${detail}`)
    }
    if (conflicts.length > 0) {
      const detail = conflicts.map((x) => `${x.doctor} — ${x.row}`).join(", ")
      toast.warning(`Conflit non résolu (garde/astreinte conservée) : ${detail}`)
    }
  }

  const patchSelectedCell = (
    patch: (cell: CellData) => CellData,
    opts?: { closeModal?: boolean; baseSchedule?: ScheduleData; postProcess?: (s: ScheduleData) => ScheduleData },
  ) => {
    if (!isAdmin || !selectedCell || !schedule) return
    // Planning de départ : celui affiché, ou une version déjà ajustée par l'appelant
    // (ex. propositions « Générer » retirées au profit d'une saisie manuelle).
    const baseSched: ScheduleData = opts?.baseSchedule ?? schedule
    const { row, day } = selectedCell
    const prevCell: CellData = baseSched[row]?.[day] || {
      value: [],
      type: "empty",
      status: "validated",
    }
    let nextCell = patch(prevCell)
    // Dès qu'une case redevient non-vide (nouvel ajout après un vidage
    // manuel), on lève le marqueur - il ne doit protéger qu'un état
    // explicitement vide, pas bloquer un futur remplissage volontaire.
    if (nextCell.manuallyCleared && (nextCell.value?.length || 0) > 0) {
      nextCell = { ...nextCell, manuallyCleared: false }
    }
    // Contenu choisi par l'admin : prioritaire sur les remplissages
    // structurels souples (roulement CH / W-O-M, etc.).
    if ((nextCell.value?.length || 0) > 0) {
      nextCell = { ...nextCell, manualAssignment: true }
    } else if (nextCell.manualAssignment) {
      // Case vidée : plus de saisie à protéger (la marque restait et faisait passer une
      // future proposition du solveur pour une saisie manuelle).
      nextCell = { ...nextCell, manualAssignment: false }
    }
    // Médecin retiré : « Générer » ne le reproposera pas dans cette case
    nextCell = noteRemovedDoctors(prevCell, nextCell)
    let newSchedule: ScheduleData = {
      ...baseSched,
      [row]: {
        ...(baseSched[row] || {}),
        [day]: nextCell,
      },
    }

    // Coro ≡ ATL Matin/Midi (Lun–Ven) : même médecin sur les deux lignes
    const twin = twinCoroAtlRow(row, day)
    if (twin && (baseSched[twin]?.[day] || newSchedule[twin])) {
      newSchedule = {
        ...newSchedule,
        [twin]: {
          ...(newSchedule[twin] || baseSched[twin] || {}),
          [day]: { ...nextCell },
        },
      }
    }

    // Visite : vacation hebdomadaire — un changement manuel sur un jour se
    // reporte du lundi au vendredi, en sautant les jours où le médecin a une
    // contrainte le matin (voir lib/visite-rotation.ts). L'admin peut décocher
    // le report pour n'affecter que la case en cours.
    if (isVisiteRow(row) && !isWeekendDay(day) && spreadVisiteToWeek) {
      newSchedule = spreadVisiteAcrossWeek(newSchedule, weekKey, day, vacations)
    }

    commitCellChanges(newSchedule, [{ row, day, prevCell, nextCell }], opts?.postProcess)
    if (opts?.closeModal) {
      setSelectedCell(null)
      setRemplacantInput("")
    }
  }

  /**
   * Enregistre des cases modifiées à la main avec leurs conséquences : repos après garde de nuit
   * (semaine suivante pour un dimanche), Cs Tessée de U, calendriers ATL Nuit et NCT.
   * Commun à la fenêtre de la case et au glisser-déposer.
   */
  const commitCellChanges = (
    editedSchedule: ScheduleData,
    changes: CellChange[],
    postProcess?: (s: ScheduleData) => ScheduleData,
  ) => {
    let newSchedule = editedSchedule
    let nextWeekUpdate: { key: string; sched: ScheduleData } | null = null
    let atlCal = atlNightCalendar
    let nctCal = nctCalendar
    for (const { row, day, prevCell, nextCell } of changes) {
    // Garde Nuit modifiée → reconstruire ½ off matin+apm du lendemain
    // (uniquement habituels + médecin(s) réellement de garde ; pas le samedi)
    // Dimanche → ½ off lundi de la semaine suivante
    if (row.includes("Garde Nuit")) {
      const prevNight = (prevCell.value || []).filter(isListedDoctor).join("|")
      const nextNight = (nextCell.value || []).filter(isListedDoctor).join("|")
      if (prevNight !== nextNight) {
        if (day === "DIMANCHE") {
          const nextWk = nextIsoWeekKey(weekKey)
          if (nextWk) {
            const nextWeekBase =
              fullSchedule[nextWk] || generateWeekSchedule(nextWk, vacations)
            let nextWeekSched = structuredClone(nextWeekBase)
            nextWeekSched = placeMondayRecoveryFromSundayNight(
              nextWeekSched,
              nightGuardDoctorsOnDay(newSchedule, "DIMANCHE"),
            )
            nextWeekUpdate = { key: nextWk, sched: nextWeekSched }
          }
        } else {
          newSchedule = syncRecoveryOffsAfterNightGuardChange(newSchedule, day)
        }
      }
    }

    // U posé en garde → retiré tout de suite de la Cs Tessée du même jour (la garde prime).
    if (/^Garde (Matin|Midi|Nuit)$/.test(row) && (nextCell.value || []).includes("U")) {
      const csRows = ["Matin - Cs Tessée", "Apm - Cs Tessée"]
      const had = csRows.filter((r) => (newSchedule[r]?.[day]?.value || []).includes("U"))
      if (had.length > 0) {
        newSchedule = applyUGardePriorityOverCsTessee(newSchedule)
        toast.info(`U de garde : retiré de ${had.join(" et ")}`)
      }
    }

    // Case ATL Nuit modifiée à la main : le calendrier ATL Nuit suit (entrée manuelle).
    if (row === ATL_NIGHT_ROW && !atlNightReadOnly) {
      const date = dateStrForWeekDay(weekKey, day)
      if (date) {
        const user = (nextCell.value || []).find((d) => isListedDoctor(d)) ?? null
        const nextCal = withAtlNightEntry(atlCal, date, user, true)
        if (JSON.stringify(nextCal) !== JSON.stringify(normalizeAtlNightCalendar(atlCal))) {
          atlCal = nextCal
          setAtlNightCalendar(nextCal)
          setAtlNightCalendarState(nextCal)
          void saveAtlNightCalendar(nextCal).then((res) => {
            if (!res.success) toast.error(`Calendrier des astreintes de nuit non enregistré : ${res.error}`)
          })
        }
      }
    }

    // Case NCT modifiée à la main (ex. W ↔ M) : le calendrier suit, sinon la
    // contrainte structurelle remettrait le médecin du calendrier.
    if (row === "Hors site - NCT") {
      const date = dateStrForWeekDay(weekKey, day)
      if (date) {
        const user = (nextCell.value || []).find((d) => isListedDoctor(d)) ?? null
        const nextCal = withNctEntry(nctCal, date, user)
        if (JSON.stringify(nextCal) !== JSON.stringify(normalizeNctCalendar(nctCal))) {
          nctCal = nextCal
          setNctCalendar(nextCal)
          setNctCalendarState(nextCal)
          void saveNctCalendar(nextCal).then((res) => {
            if (!res.success) toast.error(`Calendrier NCT non enregistré : ${res.error}`)
          })
        }
      }
    }

    }

    if (nextWeekUpdate) {
      const { key, sched } = nextWeekUpdate
      setFullSchedule({ ...fullSchedule, [weekKey]: newSchedule, [key]: sched })
      void Promise.all([
        saveWeekOrThrow(weekKey, newSchedule, currentUser || "unknown", { source: "ui" }),
        saveWeekOrThrow(key, sched, currentUser || "unknown", { source: "constraints" }),
      ]).catch((err: unknown) =>
        toast.error(`Échec de l'enregistrement : ${err instanceof Error ? err.message : "erreur inconnue"}`),
      )
      return
    }
    // Médecin délogé d'une proposition par la saisie : reproposé sur une vacation vacante
    const relocation = relocateDisplacedProposals(
      schedule,
      newSchedule,
      weekKey,
      vacations,
      buildPatternStatsFromFull(fullScheduleRef.current, weekKey),
      { previousSundayGuardDoctor },
    )
    newSchedule = relocation.schedule
    if (postProcess) newSchedule = postProcess(newSchedule)
    for (const m of relocation.moved) {
      toast.info(`${m.doctor} reproposé sur ${m.to} (${m.day.toLowerCase()})`)
    }
    for (const u of relocation.unplaced) {
      toast.info(`${u.doctor} retiré de ${u.from} (${u.day.toLowerCase()}) : aucune vacation vacante compatible`)
    }
    void updateSchedule(newSchedule)
  }

  /** Propositions « Générer » affichées : elles se réajustent autour d'une saisie manuelle. */
  const readjustProposals = (s: ScheduleData) =>
    countSolverProposalCells(s) > 0
      ? applyClinicalRotationRules(s, weekKey, vacations, buildPatternStatsFromFull(fullScheduleRef.current, weekKey), {
          previousSundayGuardDoctor,
        })
      : s

  /** Menu contextuel : retire un médecin de la case, comme la croix de la fenêtre. */
  const removeFromCellDirect = (row: string, day: string, doctor: string) => {
    const prevCell = schedule[row]?.[day]
    if (!isAdmin || !prevCell) return
    const nextCell = removeDoctorFromCellData(prevCell, doctor, adminEditsAreValidated(currentUser) ? "validated" : "pending")
    commitCellChanges(writeCell(schedule, { row, day }, nextCell), [{ row, day, prevCell, nextCell }])
  }

  /** Déplace (ou échange) un médecin entre deux cases, avec les règles de la saisie manuelle. */
  const applyMove = (move: MoveRequest, force = false) => {
    setMoving(null)
    if (!isAdmin) return
    if (isCellBlocked(move.to.row, move.to.day)) {
      toast.error("Cette case est bloquée")
      return
    }
    const refuse = (reason: string, canForce: boolean) =>
      toast.error(reason, canForce ? { action: { label: "Forcer", onClick: () => applyMoveRef.current(move, true) } } : undefined)
    const plan = planMove(schedule, weekKey, vacations, move, {
      status: adminEditsAreValidated(currentUser) ? "validated" : "pending",
      force,
      previousSundayGuardDoctor,
    })
    if (!plan.ok) {
      refuse(plan.reason, plan.canForce)
      return
    }
    const { from, to, doctor } = move
    const usesCalendar = [from.row, to.row].some((r) => r === ATL_NIGHT_ROW || r === "Hors site - NCT")
    if (!usesCalendar) {
      // Une règle automatique qui défait le déplacement est annoncée avant d'enregistrer
      const shown = applyStructuralConstraints(plan.schedule, weekKey, vacations, { vacationsReady, previousSundayGuardDoctor })
      if (!(shown[to.row]?.[to.day]?.value ?? []).includes(doctor)) {
        refuse(`${doctor} serait retiré de ${to.row} par une règle automatique`, !force)
        return
      }
    }
    commitCellChanges(plan.schedule, plan.changes, readjustProposals)
    if (plan.forcedReason) toast.warning(`Affectation forcée : ${plan.forcedReason}`)
    const before = schedule
    const canUndo = !usesCalendar && ![from, to].some((c) => c.row === "Garde Nuit" && c.day === "DIMANCHE")
    toast.success(
      plan.swappedWith ? `${doctor} et ${plan.swappedWith} échangés` : `${doctor} déplacé vers ${to.row}, ${to.day.toLowerCase()}`,
      canUndo ? { action: { label: "Annuler", onClick: () => undoMoveRef.current(before, plan.schedule, move, weekKey) } } : undefined,
    )
  }
  const applyMoveRef = React.useRef(applyMove)
  /** Remet les cases touchées par un déplacement, si elles n'ont pas changé depuis. */
  const undoMove = (before: ScheduleData, after: ScheduleData, move: MoveRequest, wk: string) => {
    const same = [move.from, move.to].every(
      (c) => JSON.stringify(schedule[c.row]?.[c.day]?.value) === JSON.stringify(after[c.row]?.[c.day]?.value),
    )
    if (wk !== weekKey || !same) {
      toast.error("Le planning affiché a changé : annulation impossible")
      return
    }
    const restored: ScheduleData = { ...schedule }
    for (const row of Object.keys(after)) {
      for (const day of DAYS) {
        const prev = before[row]?.[day]
        if (prev && JSON.stringify(prev) !== JSON.stringify(after[row]?.[day])) restored[row] = { ...restored[row], [day]: prev }
      }
    }
    void updateSchedule(restored)
  }
  const undoMoveRef = React.useRef(undoMove)
  useEffect(() => {
    applyMoveRef.current = applyMove
    undoMoveRef.current = undoMove
  })

  /** Médecin en cours d'affectation forcée (passé au patch de la case). */
  const forcedDoctorRef = React.useRef<string | null>(null)
  const addDoctorToCell = (doctor: string, opts?: { force?: boolean }) => {
    if (!isAdmin) return
    if (!selectedCell || !schedule) return

    const currentValues = schedule[selectedCell.row]?.[selectedCell.day]?.value || []
    const alreadyCount = currentValues.filter((d) => d === doctor).length
    const canDoublon = isDoublonEligibleRow(selectedCell.row) && isListedDoctor(doctor)
    const sisterRow = sisterRoomForDoublon(selectedCell.row)
    const onSister =
      Boolean(sisterRow) &&
      (schedule[sisterRow!]?.[selectedCell.day]?.value || []).includes(doctor)

    // Déjà en doublon Cs (2×) dans cette case
    if (alreadyCount >= 2) {
      toast.message(`${doctor} est déjà en doublon sur cette case`)
      return
    }

    // Déjà sur les deux salles ETT/EE
    if (alreadyCount >= 1 && onSister) {
      toast.message(`${doctor} est déjà en doublon sur les deux salles`)
      return
    }

    // 2ᵉ clic sur Cs = doublon dans la même case (pas de re-validation créneau)
    if (alreadyCount === 1 && canDoublon) {
      const newStatus = adminEditsAreValidated(currentUser) ? "validated" : "pending"
      patchSelectedCell((cell) => ({
        ...cell,
        value: [...(cell.value || []), doctor],
        type: "doctor",
        status: newStatus,
      }))
      toast.success(`${doctor}² doublon sur ${selectedCell.row}`)
      return
    }

    // 2ᵉ clic sur EE/ETT : placer aussi sur l’autre salle → badge ²
    if (alreadyCount === 1 && sisterRow && isListedDoctor(doctor) && !onSister) {
      const dateStr = dateStrForWeekDay(weekKey, selectedCell.day)
      if (dateStr) {
        const validation = canAssignDoctor(doctor, dateStr, sisterRow, vacations, {
          schedule,
          day: selectedCell.day,
        })
        if (!validation.allowed) {
          if (!opts?.force || isOnLeave(schedule, doctor, selectedCell.day, dateStr, vacations)) {
            toast.error(validation.reason || "Assignation impossible sur l’autre salle")
            return
          }
          toast.warning(`Affectation forcée : ${validation.reason || "règle non respectée"}`)
        }
      }
      const newStatus = adminEditsAreValidated(currentUser) ? "validated" : "pending"
      const sisterCell = schedule[sisterRow]?.[selectedCell.day] || {
        value: [] as string[],
        type: "empty" as const,
        status: "validated" as const,
      }
      const sisterVals = [...(sisterCell.value || [])]
      if (sisterVals.includes(doctor)) {
        toast.message(`${doctor} est déjà en doublon sur les deux salles`)
        return
      }
      void updateSchedule({
        ...schedule,
        [sisterRow]: {
          ...(schedule[sisterRow] || {}),
          [selectedCell.day]: {
            ...sisterCell,
            value: [...sisterVals, doctor],
            type: "doctor",
            status: newStatus,
            ...(opts?.force ? { forced: [...new Set([...(sisterCell.forced ?? []), doctor])] } : {}),
          },
        },
      })
      toast.success(`${doctor}² doublon ${selectedCell.row} + ${sisterRow}`)
      return
    }

    if (alreadyCount >= 1) {
      toast.message(`${doctor} est déjà sur cette case`)
      return
    }

    // Vérifier congés / créneau / exclusions (date alignée sur contraintes structurelles)
    const dateStr =
      DAYS.includes(selectedCell.day as (typeof DAYS)[number]) && isListedDoctor(doctor)
        ? dateStrForWeekDay(weekKey, selectedCell.day)
        : null
    // Saisie manuelle prioritaire sur les propositions « Générer » : une proposition qui la
    // contredit saute (case cible de garde proposée remplacée, propositions du médecin en
    // conflit retirées) au lieu de refuser ou de forcer la saisie.
    let workSchedule: ScheduleData = schedule
    const droppedProposals: string[] = []
    if (isListedDoctor(doctor)) {
      const target = replaceProposedDoctorsInTarget(workSchedule, selectedCell.row, selectedCell.day, doctor)
      workSchedule = target.schedule
      for (const d of target.replaced) droppedProposals.push(`${d} (${selectedCell.row})`)
      // EE avec infirmière : le médecin saisi remplace son binôme actuel (EE1 et EE2)
      const ee = replaceNursePartnerOnEe(workSchedule, selectedCell.row, selectedCell.day, doctor)
      if (ee.replaced.length) {
        workSchedule = ee.schedule
        toast.info(`Binôme EE : ${doctor} remplace ${ee.replaced.join(", ")}`)
      }
    }
    if (dateStr) {
      const check = (s: ScheduleData) =>
        canAssignDoctor(doctor, dateStr, selectedCell.row, vacations, {
          schedule: s,
          day: selectedCell.day,
          previousSundayGuardDoctor,
        }).allowed
      const blocking = proposalsBlockingManualAdd(workSchedule, doctor, selectedCell.row, selectedCell.day, check)
      if (blocking && blocking.length) {
        workSchedule = stripDoctorFromProposalCells(workSchedule, doctor, blocking)
        for (const b of blocking) droppedProposals.push(`${doctor} (${b.row}${b.day !== selectedCell.day ? `, ${b.day.toLowerCase()}` : ""})`)
      }
    }
    if (dateStr) {
      const validation = canAssignDoctor(doctor, dateStr, selectedCell.row, vacations, {
        schedule: workSchedule,
        day: selectedCell.day,
        previousSundayGuardDoctor,
      })
      let forcedNow = false
      if (!validation.allowed) {
        // Admin : la règle n'est qu'un avertissement (affectation forcée), sauf congé
        if (!opts?.force || isOnLeave(schedule, doctor, selectedCell.day, dateStr, vacations)) {
          toast.error(validation.reason || "Assignation impossible")
          return
        }
        forcedNow = true
        toast.warning(`Affectation forcée : ${validation.reason || "règle non respectée"}`)
      }
      if (forcedNow) forcedDoctorRef.current = doctor
      // Stress : roulement hebdomadaire — avertissement non bloquant
      const stressWarning = stressRepeatWarning(schedule, weekKey, selectedCell.row, selectedCell.day, doctor, vacations)
      if (stressWarning) toast.warning(stressWarning)
    }

    const newStatus = adminEditsAreValidated(currentUser) ? "validated" : "pending"
    patchSelectedCell((cell) => {
      const absentToday = isAbsenceRow(selectedCell.row) ? [] : absentOnPlanning(schedule, selectedCell.day)
      let base = [...(cell.value || [])].filter((d) => {
        if (absentToday.includes(d)) return false
        if (dateStr && isDoctorUnavailable(d, dateStr, vacations)) return false
        return true
      })
      if (!base.includes(doctor)) base = [...base, doctor]
      const forcedDoc = forcedDoctorRef.current === doctor
      forcedDoctorRef.current = null
      return {
        ...cell,
        value: base,
        type: base.length > 0 ? "doctor" : "empty",
        status: newStatus,
        ...(forcedDoc ? { forced: [...new Set([...(cell.forced ?? []), doctor])] } : {}),
        // Infirmière remise à la main : son planning fixe la reprend en compte
        nurseRemoved: cell.nurseRemoved?.filter((n) => n !== doctor).length
          ? cell.nurseRemoved.filter((n) => n !== doctor)
          : undefined,
        remplacant: cell.remplacant,
        request:
          newStatus === "pending"
            ? {
                requester: currentUser,
                status: "pending",
                timestamp: Date.now(),
              }
            : undefined,
      }
    }, {
      baseSchedule: workSchedule,
      // Propositions « Générer » affichées : la saisie est prise en compte et les propositions
      // se réajustent autour d'elle (médecin déplacé reproposé ailleurs, trous comblés, une
      // tâche par jour) — les cases validées / saisies ne bougent jamais.
      postProcess: readjustProposals,
    })
    if (droppedProposals.length) {
      toast.info(`Saisie prioritaire — proposition retirée : ${droppedProposals.join(", ")}`)
    }
  }

  /**
   * Fermer / rouvrir temporairement la case sélectionnée (admin). Fermée : vidée, affichée
   * « Fermée » d'une couleur distincte, jamais assignable ni proposée. Rouverte : vide, libre.
   */
  const toggleSelectedCellClosed = () => {
    if (!isAdmin || !selectedCell || !schedule) return
    const current = schedule[selectedCell.row]?.[selectedCell.day]
    const wasClosed = Boolean(current?.closed)
    if (current?.autoClosed) {
      toast.message("Case fermée automatiquement (Z absente ou prise ailleurs) : elle se rouvre dès que Z est libre")
      return
    }
    // Fermeture temporaire réservée aux cases vides : une case remplie n'est jamais fermée.
    if (!wasClosed && (current?.value?.length ?? 0) > 0) {
      toast.error("Case remplie : retirez d'abord les médecins avant de la fermer temporairement")
      return
    }
    patchSelectedCell(
      (cell) => ({
        ...cell,
        value: [],
        type: "empty",
        status: "validated",
        closed: wasClosed ? undefined : true,
        manuallyCleared: true,
        remplacant: undefined,
        forced: undefined,
        patientCounts: undefined,
        request: undefined,
      }),
      { closeModal: true },
    )
    toast.success(
      wasClosed
        ? `${selectedCell.row} (${selectedCell.day.toLowerCase()}) rouverte`
        : `${selectedCell.row} (${selectedCell.day.toLowerCase()}) fermée temporairement`,
    )
  }

  const addRemplacantToCell = () => {
    if (!isAdmin || !selectedCell || !schedule) return
    const label = normalizeRemplacantLabel(remplacantInput)
    if (!label) {
      toast.error(
        remplacantInput.trim() && isListedDoctor(remplacantInput.trim())
          ? "Ce code existe déjà dans la liste — utilisez le bouton correspondant"
          : "Nom de remplaçant invalide (1–40 caractères)",
      )
      return
    }
    const cell = schedule[selectedCell.row]?.[selectedCell.day]
    const currentValues = cell?.value || []
    if (cell?.remplacant === label || currentValues.includes(label)) {
      toast.message("Ce remplaçant est déjà dans la case")
      return
    }

    const newStatus = adminEditsAreValidated(currentUser) ? "validated" : "pending"
    patchSelectedCell(
      (prev) => {
        const values = [...(prev.value || [])]
        if (!values.includes(label)) values.push(label)
        return {
          ...prev,
          value: values,
          remplacant: label,
          type: "doctor",
          status: newStatus,
          request:
            newStatus === "pending"
              ? {
                  requester: currentUser,
                  status: "pending",
                  timestamp: Date.now(),
                }
              : undefined,
        }
      },
      { closeModal: true },
    )
    toast.success(`Remplaçant « ${label} » ajouté dans la case`)
  }

  const removeDoctorFromCell = (indexToRemove: number) => {
    if (!isAdmin || !selectedCell) return

    const currentCell = schedule[selectedCell.row]?.[selectedCell.day]
    const currentValues = currentCell?.value || []
    const removed = currentValues[indexToRemove]
    const newValues = currentValues.filter((_, index) => index !== indexToRemove)
    const newStatus = adminEditsAreValidated(currentUser) ? "validated" : "pending"

    // Médecin de Garde Matin retiré de sa Cs PSS (4) : on le note pour que la règle ne le remette pas
    const declinedCs = Boolean(removed && currentCell?.patientCounts?.[removed])
    const patientCounts = declinedCs
      ? Object.fromEntries(Object.entries(currentCell?.patientCounts ?? {}).filter(([d]) => d !== removed))
      : currentCell?.patientCounts

    patchSelectedCell(
      (cell) => ({
        ...cell,
        value: newValues,
        ...(declinedCs
          ? { csPssDeclined: removed, patientCounts: Object.keys(patientCounts ?? {}).length ? patientCounts : undefined }
          : {}),
        remplacant:
          cell.remplacant && removed === cell.remplacant ? undefined : cell.remplacant,
        type: newValues.length > 0 || (cell.remplacant && removed !== cell.remplacant) ? "doctor" : "empty",
        status: newStatus,
        // Case réellement vidée par l'admin (plus aucun médecin/remplaçant) :
        // empêche tout mécanisme de remplissage automatique de la re-remplir
        // (confirmé utilisateur 31/07/2026).
        manuallyCleared:
          newValues.length === 0 && !(cell.remplacant && removed !== cell.remplacant) ? true : cell.manuallyCleared,
        request:
          newStatus === "pending"
            ? {
                requester: currentUser,
                status: "pending",
                timestamp: Date.now(),
              }
            : undefined,
      }),
      { closeModal: true },
    )
  }

  const validateCell = () => {
    // Tout admin peut valider une proposition « Générer » (pending)
    if (!selectedCell || !isAdmin) return

    const { row, day } = selectedCell
    const cell = schedule[row]?.[day]
    if (!cell) return
    const validated: CellData = {
      ...cell,
      status: "validated",
      request: undefined,
    }
    let newSchedule: ScheduleData = {
      ...schedule,
      [row]: {
        ...schedule[row],
        [day]: validated,
      },
    }
    // Coro ≡ ATL : valider les deux lignes ensemble
    const twin = twinCoroAtlRow(row, day)
    if (twin && schedule[twin]?.[day]) {
      newSchedule = {
        ...newSchedule,
        [twin]: {
          ...schedule[twin],
          [day]: {
            ...schedule[twin][day],
            status: "validated",
            request: undefined,
            value: [...(validated.value || [])],
            type: validated.type,
            remplacant: validated.remplacant,
          },
        },
      }
    }

    void updateSchedule(newSchedule)
    setSelectedCell(null)
    toast.success("Proposition validée")

    // Combo : après validation Garde Sam, mémoriser le médecin réel
    if (
      isWomComboWeekend(weekKey) &&
      day === "SAMEDI" &&
      (row === "Garde Matin" || row === "Garde Midi" || row === "Garde Nuit")
    ) {
      void recordLastComboGardeFromSchedule(weekKey, newSchedule).catch((err) => {
        console.warn("[schedule-app] last_combo_garde after validate:", err)
      })
    }
  }

  const pendingRequests = useMemo(
    () => changeRequests.filter((r) => r.status === "pending"),
    [changeRequests],
  )

  // Coloration de la cloche (confirmé utilisateur 01/08/2026) : rouge = une
  // demande à traiter (admin : n'importe laquelle ; non-admin : les
  // siennes), bleu = seulement des demandes déjà traitées, gris = rien.
  const myRequests = useMemo(
    () => (currentUserId ? changeRequests.filter((r) => r.requester_id === currentUserId) : []),
    [changeRequests, currentUserId],
  )
  const myPendingRequests = useMemo(
    () => myRequests.filter((r) => r.status === "pending"),
    [myRequests],
  )
  const relevantPendingCount = isAdmin ? pendingRequests.length : myPendingRequests.length
  const relevantProcessedCount = isAdmin
    ? changeRequests.filter((r) => r.status !== "pending").length
    : myRequests.filter((r) => r.status !== "pending").length
  const bellColorClass =
    relevantPendingCount > 0
      ? "bg-red-500 text-white border-red-500 hover:bg-red-600"
      : relevantProcessedCount > 0
        ? "bg-sky-500 text-white border-sky-500 hover:bg-sky-600"
        : "bg-white text-slate-700 border-slate-200"

  const vacationPayload = useMemo(
    () =>
      (vacations || []).map((v) => ({
        doctor_id: v.doctor_id || "",
        start_date: v.start_date,
        end_date: v.end_date,
      })),
    [vacations],
  )

  const currentWeekRequest = useMemo(
    () =>
      buildCurrentWeekRequestPayload({
        weekStartDate: isoWeekStart,
        weekNumber: currentWeekInfo.week,
        vacations: vacationPayload,
        schedule,
      }),
    [isoWeekStart, currentWeekInfo.week, vacationPayload, schedule],
  )

  const submitRequest = async () => {
    if (!requestedDoctor.trim()) {
      toast.error("Veuillez indiquer les initiales du médecin remplaçant")
      return
    }

    if (!isAdmin && requestModal.row && requestModal.day && schedule) {
      const cellValues = schedule[requestModal.row]?.[requestModal.day]?.value || []
      const isTenant = Boolean(doctorCode && cellValues.includes(doctorCode))
      if (!isTenant) {
        toast.error("Vous devez être l'occupant actuel de cette case pour demander un changement.")
        return
      }
    }

    setIsSubmitting(true)
    try {
      const res = await fetch("/api/change-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          week_key: weekKey,
          day_name: requestModal.day,
          row_key: requestModal.row,
          slot: requestModal.slot,
          current_doctor: requestModal.currentDoctor || "",
          requested_doctor: requestedDoctor.trim().toUpperCase(),
          reason: reason.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Erreur")
      toast.success("Demande envoyée !")
      setRequestModal({ open: false, row: "", day: "" })
      setRequestedDoctor("")
      setReason("")
      await refreshRequests()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erreur lors de l'envoi")
    } finally {
      setIsSubmitting(false)
    }
  }

  const approveRequest = async (req: ChangeRequest) => {
    const result = await applyChangeRequest(req.id)
    if (!result.success) {
      toast.error(result.error || "Erreur lors de l'approbation")
      return
    }
    toast.success(result.message)
    // Recharger la semaine (saveScheduleToDb a déjà sync le blob)
    const { data } = await supabase
      .from("schedules")
      .select("schedule_data")
      .eq("week_key", weekKey)
      .single()
    if (data?.schedule_data) {
      setFullSchedule((prev) => ({
        ...prev,
        [weekKey]: data.schedule_data as ScheduleData,
      }))
    }
    await refreshRequests()
  }

  const rejectRequest = async (req: ChangeRequest) => {
    const result = await rejectChangeRequest(req.id)
    if (!result.success) {
      toast.error(result.error || "Erreur lors du rejet")
      return
    }
    toast.success(result.message)
    await refreshRequests()
  }

  const removeRequest = async (req: ChangeRequest) => {
    const result = await deleteChangeRequest(req.id)
    if (!result.success) {
      toast.error(result.error || "Erreur lors de la suppression")
      return
    }
    toast.success("Message supprimé avec succès")
    await refreshRequests()
  }

  const applyVoiceOrUploadResult = useCallback(
    (data: {
      parsed_commands?: ServerVoiceCommand[]
      parsed_command?: {
        date: string
        slot: string
        activity: string
        doctor_out?: string | null
        doctor_in: string
        end_date?: string
      }
      nct_assignments?: NctAssignment[]
      updated_schedule?: { assignments?: Array<any>; warnings?: string[] }
      raw_extraction?: { rows?: Array<any> }
      mapped_existing_schedule?: Record<string, string[]>
      operations?: Array<{ action: string; doctor?: string; day?: string; row?: string }>
      warnings?: string[]
    }) => {
      // Calendrier NCT multi-semaines (saisie manuelle / dictée de liste)
      if (data?.nct_assignments?.length) {
        const { next, touchedWeekKeys, applied, skipped } = applyNctAssignmentsToFullSchedule(
          fullSchedule,
          data.nct_assignments,
        )
        if (applied === 0) {
          toast.error("Aucune NCT appliquée (dates ou médecins invalides)")
          return
        }
        setFullSchedule(next)
        // Le calendrier suit la liste dictée (sinon la contrainte structurelle la défait)
        {
          const merged = normalizeNctCalendar([
            ...nctCalendar,
            ...data.nct_assignments.map((a) => ({ date: a.date, user: a.doctor })),
          ])
          setNctCalendar(merged)
          setNctCalendarState(merged)
          void saveNctCalendar(merged).then((res) => {
            if (!res.success) toast.error(`Calendrier NCT non enregistré : ${res.error}`)
          })
        }
        void (async () => {
          try {
            for (const wk of touchedWeekKeys) {
              const weekData = next[wk]
              if (weekData) {
                await saveWeekOrThrow(wk, weekData, currentUser || "unknown", { source: "voice" })
              }
            }
            toast.success(
              `${applied} NCT enregistrée(s) sur ${touchedWeekKeys.length} semaine(s)`,
            )
            if (skipped.length) {
              toast.warning(`Ignorées : ${skipped.slice(0, 3).join(", ")}`)
            }
          } catch (err) {
            console.error("[nct] save failed:", err)
            toast.error("NCT appliquées en mémoire mais sauvegarde partielle en échec")
          }
        })()
        return
      }

      // Consignes interprétées par le serveur : toutes appliquées, sur la semaine de chacune.
      if (data?.parsed_commands?.length) {
        const outcome = applyServerVoiceCommands(
          { ...fullScheduleRef.current, [weekKey]: schedule },
          data.parsed_commands,
          vacations,
        )
        const touched = Object.keys(outcome.weeks)
        if (outcome.warnings.length) toast.warning(outcome.warnings.slice(0, 4).join("\n"), { duration: 9000 })
        if (data.parsed_commands.some((c) => c.confidence === "low")) {
          toast.warning("Interprétation incertaine : vérifiez le planning.")
        }
        void (async () => {
          try {
            for (const wk of touched) {
              const before = fullScheduleRef.current[wk]
              const after = outcome.weeks[wk]
              // Affiché tout de suite, retiré si l'enregistrement est refusé
              fullScheduleRef.current = { ...fullScheduleRef.current, [wk]: after }
              setFullSchedule((prev) => ({ ...prev, [wk]: after }))
              try {
                await saveWeekOrThrow(wk, after, currentUser || "unknown", { source: "voice" })
              } catch (err) {
                setFullSchedule((prev) => {
                  if (prev[wk] !== after) return prev
                  const next = { ...prev }
                  if (before) next[wk] = before
                  else delete next[wk]
                  return next
                })
                throw err
              }
            }
            for (const a of outcome.absences) {
              const res = await addVacation(
                a.doctor,
                a.start,
                a.end,
                a.congres ? "Congrès (consigne vocale)" : "Absence (consigne vocale)",
              )
              if (!res.success) throw new Error(res.error || `absence de ${a.doctor} refusée`)
              outcome.applied.push(`${a.doctor} absent du ${a.start} au ${a.end}`)
            }
            if (outcome.absences.length) await loadVacations()
            if (outcome.applied.length) toast.success(outcome.applied.join("\n"), { duration: 7000 })
            // Affiche la semaine modifiée si ce n'est pas celle à l'écran
            const changedWeeks = [...touched, ...outcome.absences.map((a) => weekKeyFromIsoDate(a.start))]
            if (changedWeeks.length && !changedWeeks.includes(weekKey)) {
              const first = data.parsed_commands?.find((c) => weekKeyFromIsoDate(c.date) === changedWeeks[0])
              if (first) setCurrentDate(new Date(`${first.date}T12:00:00`))
            }
          } catch (err) {
            console.error("[voice] enregistrement en échec:", err)
            toast.error(`Consigne non enregistrée : ${err instanceof Error ? err.message : "erreur inconnue"}`)
          }
        })()
        return
      }

      // Absence dictée (« FV est absent la semaine 53 ») = vrai congé : enregistré dans les congés,
      // ce qui retire le médecin de ses cases (gardes comprises) et le bloque pour le solveur.
      {
        const pc = data?.parsed_command
        const act = String(pc?.activity || "").toUpperCase()
        if (pc?.doctor_in && pc.date && (act === "VACANCES" || act === "CONGES" || act === "CONGE" || act === "CONGRES")) {
          const start = pc.date
          const end = pc.end_date && pc.end_date >= start ? pc.end_date : start
          const doctor = pc.doctor_in
          void (async () => {
            const res = await addVacation(
              doctor,
              start,
              end,
              act === "CONGRES" ? "Congrès (consigne vocale)" : "Absence (consigne vocale)",
            )
            if (!res.success) {
              toast.error(`Absence non enregistrée : ${res.error || "erreur inconnue"}`)
              return
            }
            await loadVacations()
            setCurrentDate(new Date(`${start}T12:00:00`))
            toast.success(
              start === end
                ? `${doctor} absent le ${start} : retiré de ses cases`
                : `${doctor} absent du ${start} au ${end} : retiré de ses cases`,
            )
          })()
          return
        }
      }

      const original = schedule
      let next = schedule
      let changed = false
      let targetWeekKey = weekKey
      let crossWeek = false

      if (data?.parsed_command?.doctor_in) {
        const cmd = {
          ...data.parsed_command,
          activity: String(data.parsed_command.activity || "").toUpperCase(),
          slot:
            String(data.parsed_command.activity || "").toUpperCase() === "NCT"
              ? "nuit"
              : data.parsed_command.slot,
        }
        targetWeekKey = weekKeyFromIsoDate(cmd.date)
        if (targetWeekKey !== weekKey) {
          crossWeek = true
          const base =
            fullSchedule[targetWeekKey] || generateWeekSchedule(targetWeekKey, vacations)
          const before = JSON.stringify(base)
          // Saisie admin : prioritaire sur les règles et transmise au solveur (consigne 21/12/2026)
          const finalized = finalizeImportedCells(
            base,
            applyParsedCommandToSchedule(base, cmd),
            targetWeekKey,
            vacations,
          )
          const updated = finalized.schedule
          if (finalized.warnings.length) toast.warning(finalized.warnings.slice(0, 3).join("\n"))
          if (JSON.stringify(updated) !== before) {
            setFullSchedule((prev) => ({ ...prev, [targetWeekKey]: updated }))
            void (async () => {
              try {
                await saveWeekOrThrow(targetWeekKey, updated, currentUser || "unknown", {
                  source: "voice",
                })
                toast.success(`Commande appliquée sur ${targetWeekKey} (semaine de la consigne)`)
                // Affiche la semaine modifiée : le changement est visible immédiatement
                setCurrentDate(new Date(`${cmd.date}T12:00:00`))
              } catch (err) {
                console.error("[voice] cross-week save failed:", err)
                toast.error("Commande appliquée en mémoire mais sauvegarde en échec")
              }
            })()
            return
          }
        } else {
          const before = JSON.stringify(next)
          next = applyParsedCommandToSchedule(next, cmd)
          if (JSON.stringify(next) !== before) changed = true
        }
      }

      if (data?.raw_extraction?.rows?.length) {
        const before = JSON.stringify(next)
        next = applyPdfExtractionToSchedule(next, data.raw_extraction.rows)
        if (JSON.stringify(next) !== before) changed = true
      }

      if (data?.mapped_existing_schedule && !data?.parsed_command) {
        const before = JSON.stringify(next)
        next = applyMappedExistingSchedule(next, data.mapped_existing_schedule)
        if (JSON.stringify(next) !== before) changed = true
      }

      for (const op of data?.operations || []) {
        if ((op.action !== "add" && op.action !== "remove") || !op.day || !op.row || !op.doctor) continue
        const cell = next[op.row]?.[op.day]
        if (!cell) continue
        let value = cell.value
        if (op.action === "add" && !value.includes(op.doctor)) value = [...value, op.doctor]
        if (op.action === "remove") value = value.filter((d) => d !== op.doctor)
        next = {
          ...next,
          [op.row]: {
            ...next[op.row],
            [op.day]: { ...cell, value, type: value.length ? "doctor" : "empty" },
          },
        }
        changed = true
      }

      // Fallback solveur : même si parsed_command est présent mais n'a rien changé
      // (ligne absente, mapping raté…). Voice = merge large, pas seulement propositions Générer.
      if (!changed && !crossWeek && data?.updated_schedule?.assignments?.length) {
        const before = JSON.stringify(next)
        next = mergeAssignmentsIntoSchedule(next, data.updated_schedule.assignments, {
          forcePending: false,
          proposalRowsOnly: false,
        })
        if (JSON.stringify(next) !== before) changed = true
      }

      const warnings = data?.warnings || data?.updated_schedule?.warnings || []
      if (warnings.length) toast.warning(warnings.slice(0, 3).join("\n"))

      if (changed) {
        // Cases touchées par la consigne / l'import = saisies admin : conservées par les règles
        // automatiques et transmises au solveur comme affectations fixes (consigne 21/12/2026).
        const finalized = finalizeImportedCells(original, next, weekKey, vacations)
        next = finalized.schedule
        if (finalized.warnings.length) {
          toast.warning(
            finalized.warnings.slice(0, 3).join("\n") +
              (finalized.warnings.length > 3 ? `\n… +${finalized.warnings.length - 3}` : ""),
          )
        }
        const source: ScheduleSaveSource = data?.raw_extraction?.rows?.length
          ? "pdf"
          : data?.mapped_existing_schedule && !data?.parsed_command
            ? "csv"
            : "voice"
        void updateSchedule(next, source)
      } else if (data?.parsed_command || data?.updated_schedule) {
        toast.warning(
          "Commande reçue mais aucune cellule modifiée sur la semaine affichée — vérifiez la date / le créneau.",
        )
      }
    },
    // updateSchedule / fullSchedule intentionally captured for apply-after-response
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedule, fullSchedule, currentUser, setFullSchedule, weekKey, vacations],
  )

  const handleNoteClick = (day: string) => {
    // Notes du jour : édition/ajout/suppression réservés à l'admin uniquement
    // (confirmé utilisateur 01/08/2026) - les autres utilisateurs peuvent
    // uniquement LIRE la note, jamais la modifier.
    if (!isAdmin) {
      toast.message("Seul l'administrateur peut modifier les notes du jour")
      return
    }

    setNoteDay(day)
    setCurrentNote(schedule["Notes du jour"]?.[day]?.value?.[0] || "")
    setNoteModalOpen(true)
  }

  // Note privée admin -> médecin (confirmé utilisateur 01/08/2026).
  const openPrivateNoteModal = async () => {
    const dateStr = dateStrForWeekDay(weekKey, DAYS[currentDayIndex])
    if (!dateStr) return
    setPrivateNoteModal({ open: true, targetDoctor: "", text: "" })
  }

  const loadExistingPrivateNoteForDoctor = async (doctor: string) => {
    const dateStr = dateStrForWeekDay(weekKey, DAYS[currentDayIndex])
    if (!dateStr || !doctor) {
      setPrivateNoteModal((prev) => ({ ...prev, targetDoctor: doctor, text: "" }))
      return
    }
    const notes = await getAllPrivateNotesForDate(dateStr)
    const existing = notes.find((n) => n.target_doctor === doctor)
    setPrivateNoteModal((prev) => ({ ...prev, targetDoctor: doctor, text: existing?.note_text || "" }))
  }

  const savePrivateNote = async () => {
    const dateStr = dateStrForWeekDay(weekKey, DAYS[currentDayIndex])
    if (!dateStr || !privateNoteModal.targetDoctor) {
      toast.error("Veuillez choisir un médecin destinataire")
      return
    }
    if (!privateNoteModal.text.trim()) {
      const result = await deletePrivateNote(dateStr, privateNoteModal.targetDoctor)
      if (!result.success) {
        toast.error(result.error || "Erreur lors de la suppression")
        return
      }
      toast.success("Note privée supprimée")
    } else {
      const result = await upsertPrivateNote(dateStr, privateNoteModal.targetDoctor, privateNoteModal.text.trim())
      if (!result.success) {
        toast.error(result.error || "Erreur lors de l'enregistrement")
        return
      }
      toast.success(`Note privée enregistrée pour ${privateNoteModal.targetDoctor}`)
    }
    // Rafraîchir la liste locale des notes privées
    const notes = await getAllPrivateNotesForDate(dateStr)
    setPrivateNotesList(notes || [])
    setPrivateNoteModal({ open: false, targetDoctor: "", text: "" })
  }

  const removePrivateNoteItem = async (dateStr: string, doctor: string) => {
    const result = await deletePrivateNote(dateStr, doctor)
    if (!result.success) {
      toast.error(result.error || "Erreur lors de la suppression")
      return
    }
    toast.success("Note privée supprimée")
    if (doctor === doctorCode) {
      setMyPrivateNote("")
    }
    const notes = await getAllPrivateNotesForDate(dateStr)
    setPrivateNotesList(notes || [])
  }

  const saveNote = () => {
    const trimmed = currentNote.trim()
    const prevCell = schedule["Notes du jour"]?.[noteDay] || {
      value: [],
      type: "empty" as const,
      status: "validated" as const,
    }
    const newSchedule: ScheduleData = {
      ...schedule,
      "Notes du jour": {
        ...(schedule["Notes du jour"] || {}),
        [noteDay]: {
          ...prevCell,
          value: trimmed ? [trimmed] : [],
          type: trimmed ? "empty" : "empty",
          status: "validated",
        },
      },
    }

    void updateSchedule(newSchedule)
    setNoteModalOpen(false)
    toast.success(trimmed ? "Note enregistrée" : "Note effacée")
  }

  const nextWeek = () => {
    const next = new Date(currentDate)
    next.setDate(next.getDate() + 7)
    setCurrentDate(next)
  }

  const prevWeek = () => {
    const prev = new Date(currentDate)
    prev.setDate(prev.getDate() - 7)
    setCurrentDate(prev)
  }

  const goToToday = () => {
    setCurrentDate(new Date())
  }

  const goToDay = (dayIndex: number) => {
    const newDate = new Date(currentDate)
    const currentDay = newDate.getDay() // 0 = Sunday
    const diff = dayIndex - (currentDay === 0 ? 6 : currentDay - 1)
    newDate.setDate(newDate.getDate() + diff)
    setCurrentDate(newDate)
  }

  /** Jour précédent / suivant (balayage sur la vue Aujourd'hui) — passe d'une semaine à l'autre. */
  const shiftDay = (delta: -1 | 1) => {
    const next = new Date(currentDate)
    next.setDate(next.getDate() + delta)
    setCurrentDate(next)
  }

  // Ordre des lignes de la grille globale (CDL retirée : seules les lignes du gabarit)
  const globalRowKeys = Object.keys(generateWeekSchedule(weekKey))

  const getRowColor = (rowKey: string) => {
    if (rowKey.includes("Vacance")) return "bg-orange-100/50 hover:bg-orange-100"
    if (rowKey.includes("Rythmo")) return "bg-yellow-100/50 hover:bg-yellow-100"
    if (rowKey.includes("Coro")) return "bg-sky-100/50 hover:bg-sky-100"

    if (rowKey.includes("Matin")) return "bg-blue-50/50 hover:bg-blue-50"
    if (rowKey.includes("Apm")) return "bg-orange-50/50 hover:bg-orange-50"
    if (rowKey.includes("Garde") || rowKey.includes("Astreinte")) return "bg-red-50/50 hover:bg-red-50"
    if (rowKey.includes("Hors site")) return "bg-slate-50/50 hover:bg-slate-100"
    return "hover:bg-slate-50"
  }

  const isDateHoliday = (dateStr: string) => {
    // dateStr is dd/mm/yy
    const [day, month, year] = dateStr.split("/")
    const fullYear = Number.parseInt(year) + 2000
    const holidays = getFrenchPublicHolidays(fullYear)
    const key = `${day}/${month}/${fullYear}`
    return holidays[key] // returns Name of holiday or undefined
  }

  /** Vacances scolaires zone B du jour (mêmes codes couleur que le calendrier NCT). */
  const schoolHolidayOfDay = (day: string) => {
    const iso = dateStrForWeekDay(weekKey, day)
    return iso ? schoolHolidayZoneB(iso) : null
  }

  const isAllowedOnHoliday = (rowKey: string) => {
    return rowKey.includes("Astreintes ATL") || rowKey.includes("Garde")
  }

  const isCellBlocked = (row: string, day: string) => {
    // Weekend rule: Block everything except Astreintes and Gardes
    if ((day === "SAMEDI" || day === "DIMANCHE") && !isAllowedOnHoliday(row)) {
      return true
    }

    // Jour férié : tout fermé sauf Astreintes ATL et Gardes (règle absolue)
    if (isHolidayClosedSlot(row, holidayNameForWeekDay(weekKey, day))) return true

    // NCT : ouverte uniquement aux dates du calendrier NCT, sinon grisée
    if (row === "Hors site - NCT") {
      const nctDate = dateStrForWeekDay(weekKey, day)
      if (nctDate && !nctCalendar.some((e) => e.date === nctDate)) return true
    }

    // Cases fermées : Stress vendredi apm, EE1 matin sauf jeudi
    if (isSlotClosed(row, day)) return true

    // IRM réservée à S : rien à proposer s'il est en congés ce jour-là
    if (isIrmSlotClosed(row, dateStrForWeekDay(weekKey, day), vacations)) return true

    // ETT Tessé : vacation de Val — grisée si Val est prise ailleurs ce créneau
    if (isEttTesseSlotClosed(schedule, row, day)) return true

    // Rythmo lundi/jeudi matin, rééducation mardi/jeudi, LFB/PSSL/NCT hors
    // jeudi, Scinti jeudi/vendredi, IRM hors lundi/vendredi :
    // toutes déclarées dans `STRUCTURAL_CLOSED_SLOTS` et déjà couvertes par
    // `isSlotClosed` ci-dessus — le moteur et l'affichage lisent la même table.

    // Astreintes ATL Midi & Coro AM : fermées (non attribuables) de Lundi à Vendredi de S31 à S34 inclus — levée auto dès S35
    if (
      (row.includes("Astreintes ATL Midi") || (row.includes("Coro") && (row.includes("Apm") || row.includes("Midi")))) &&
      currentWeekInfo.week >= 31 &&
      currentWeekInfo.week <= 34 &&
      ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"].includes(day)
    ) {
      return true
    }

    if (row.includes("Entrées PSS") && ["MERCREDI", "JEUDI", "VENDREDI"].includes(day)) return true

    return false
  }

  // --- Grille : filtres, déplacement, mise en évidence -------------------------------------
  const conflictRows = new Set(planningConflicts.map((c) => c.row))
  const visibleRowKeys = globalRowKeys.filter(
    (r) =>
      (!gridFilter.group || rowGroupOf(r)?.id === gridFilter.group) &&
      (!gridFilter.onlyConflicts || conflictRows.has(r)),
  )

  const showInGrid = (target: { row: string; day?: string }) => {
    setGridFilter(EMPTY_GRID_FILTER)
    setActiveTab("all")
    setReveal(target)
  }
  const focusDoctorInGrid = (doctor: string) => {
    setDoctorSheet(null)
    setGridFilter({ ...EMPTY_GRID_FILTER, doctor })
    setActiveTab("all")
  }
  const openDoctor = (code: string) => (isAdmin || code === doctorCode ? setDoctorSheet(code) : focusDoctorInGrid(code))
  /** Admin : ouvre la case sur place. Praticien, ou case bloquée : la montre dans la grille. */
  const openCell = (row: string, day: string) =>
    isAdmin && !isCellBlocked(row, day) ? handleCellClick(row, day) : showInGrid({ row, day })

  /** Pendant un déplacement : cases possibles cerclées, les autres estompées (sans re-rendu). */
  const markDropTargets = (move: Omit<MoveRequest, "to"> | null) => {
    const grid = gridRef.current
    if (!grid) return
    grid.querySelectorAll<HTMLElement>("td[data-day]").forEach((td) => {
      delete td.dataset.over
      if (!move) {
        delete td.dataset.drop
        return
      }
      const to = { row: td.dataset.row!, day: td.dataset.day! }
      td.dataset.drop =
        !isCellBlocked(to.row, to.day) && planMove(schedule, weekKey, vacations, { ...move, to }, { previousSundayGuardDoctor }).ok
          ? "ok"
          : "no"
    })
    if (move) grid.dataset.moving = ""
    else delete grid.dataset.moving
  }
  const startMove = (doctor: string, row: string, day: string) => {
    setMoving({ doctor, row, day })
    markDropTargets({ doctor, from: { row, day } })
  }
  const cancelMove = () => {
    setMoving(null)
    markDropTargets(null)
  }
  const gridDragHandlers = isAdmin
    ? {
        onDragStart: (e: React.DragEvent) => {
          const chip = (e.target as HTMLElement).closest<HTMLElement>("[data-doc]")
          const td = chip?.closest<HTMLElement>("td[data-day]")
          if (!chip || !td) return
          const from = { row: td.dataset.row!, day: td.dataset.day! }
          draggedDoctor.current = { doctor: chip.dataset.doc!, from }
          e.dataTransfer.effectAllowed = "move"
          e.dataTransfer.setData("text/plain", chip.dataset.doc!)
          // Après la capture de l'image de glissement par le navigateur
          setTimeout(() => draggedDoctor.current && markDropTargets(draggedDoctor.current), 0)
        },
        onDragOver: (e: React.DragEvent) => {
          if (!draggedDoctor.current) return
          const td = (e.target as HTMLElement).closest<HTMLElement>("td[data-day]")
          gridRef.current?.querySelectorAll<HTMLElement>("td[data-over]").forEach((o) => o !== td && delete o.dataset.over)
          if (!td) return
          e.preventDefault()
          td.dataset.over = ""
        },
        onDrop: (e: React.DragEvent) => {
          const td = (e.target as HTMLElement).closest<HTMLElement>("td[data-day]")
          const drag = draggedDoctor.current
          draggedDoctor.current = null
          markDropTargets(null)
          if (!td || !drag) return
          e.preventDefault()
          const to = { row: td.dataset.row!, day: td.dataset.day! }
          if (to.row !== drag.from.row || to.day !== drag.from.day) applyMove({ ...drag, to })
        },
        onDragEnd: () => {
          draggedDoctor.current = null
          markDropTargets(null)
        },
      }
    : {}

  // --- Navigation, recherche, notifications -------------------------------------------------
  const appActions: AppAction[] = [
    { id: "conges", label: isAdmin ? "Congés" : "Mes congés", icon: Palmtree, inSidebar: true, run: () => { setSelectedDoctorForVacations(""); setVacationsModalOpen(true) } },
    { id: "messages", label: "Messages et demandes", icon: Mail, inSidebar: true, badge: isAdmin ? Math.max(inboxTotal, relevantPendingCount) : relevantPendingCount, run: () => { setRequestsTab("messages"); setShowRequests(true) } },
    { id: "gardes-we", label: "Gardes de week-end", icon: CalendarCheck2, inSidebar: true, run: () => setShowGuardPicks(true) },
    ...(isAdmin || canViewAtlNight ? [{ id: "atl", label: "Astreintes de nuit", icon: Moon, inSidebar: true, run: () => setAtlNightModalOpen(true) }] : []),
    ...(isAdmin || canViewNct ? [{ id: "nct", label: "Calendrier NCT", icon: CalendarDays, inSidebar: true, run: () => setNctModalOpen(true) }] : []),
    { id: "stats", label: "Statistiques", icon: BarChart3, inSidebar: true, run: openWorkloadStats },
    ...(isAdmin
      ? [
          { id: "projection", label: "Projection 6 mois", icon: TrendingUp, inSidebar: true, run: () => setShowSixMonthProjection(true) },
          { id: "pdf", label: "Exporter la semaine en PDF", icon: FileDown, inSidebar: true, run: () => void exportWeekPdf() },
          { id: "comptes", label: "Comptes", icon: UserCog, inSidebar: true, run: () => router.push("/protected/admin/users") },
        ]
      : []),
    { id: "semaine", label: "Revenir à la semaine actuelle", icon: CalendarIcon, run: goToToday },
    { id: "theme", label: isDark ? "Mode clair" : "Mode sombre", icon: isDark ? Sun : Moon, run: () => setTheme(isDark ? "light" : "dark") },
    { id: "aide", label: "Raccourcis clavier", icon: Info, run: () => setShortcutsOpen(true) },
  ]
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
  const pendingCount = isAdmin ? Math.max(inboxTotal, relevantPendingCount) : relevantPendingCount
  const notifications: AppNotification[] = [
    ...(isAdmin && planningConflicts.length
      ? [{ id: "conflits", tone: "alert" as const, title: plural(planningConflicts.length, "conflit", "conflits") + ` en semaine ${currentWeekInfo.week}`, text: `${planningConflicts[0].doctor}, ${planningConflicts[0].row} : ${planningConflicts[0].reason}`, run: () => { setActiveTab("all"); setGridFilter({ ...EMPTY_GRID_FILTER, onlyConflicts: true }) } }]
      : []),
    ...(isAdmin && solverProposalCount
      ? [{ id: "propositions", tone: "warn" as const, title: plural(solverProposalCount, "proposition à valider", "propositions à valider"), text: "Proposées par Générer, pas encore validées", run: () => setActiveTab("all") }]
      : []),
    ...(pendingCount
      ? [{ id: "demandes", tone: "warn" as const, title: plural(pendingCount, "message ou demande en attente", "messages ou demandes en attente"), text: (isAdmin && inboxTitle) || "À lire dans Messages et demandes", run: () => { setRequestsTab("messages"); setShowRequests(true) } }]
      : []),
    ...(!isAdmin && myPrivateNote
      ? [{ id: "note", tone: "info" as const, title: "Note de l'administrateur", text: myPrivateNote, run: () => setActiveTab("today") }]
      : []),
  ]

  return (
    <div className="flex h-dvh overflow-hidden">
      <AppSidebar tab={selectedTab} onTab={setActiveTab} actions={appActions} onSearch={() => setSearchOpen(true)} />
    <div className="app-canvas flex min-w-0 flex-1 flex-col overflow-hidden">
      <NavigationLayer
        search={{ open: searchOpen, onOpenChange: setSearchOpen }}
        help={{ open: shortcutsOpen, onOpenChange: setShortcutsOpen }}
        currentDate={currentDate}
        onTab={setActiveTab}
        onDate={setCurrentDate}
        onDoctor={openDoctor}
        onActivity={(row) => showInGrid({ row })}
        activities={globalRowKeys.filter((r) => r !== "Notes du jour")}
        actions={appActions}
        onShift={(d) => (d === 1 ? nextWeek() : prevWeek())}
        onToday={goToToday}
        onEscape={cancelMove}
      />
      {doctorSheet && (
        <Suspense fallback={null}>
          <DoctorSheet
            code={doctorSheet}
            onClose={() => setDoctorSheet(null)}
            schedule={schedule}
            fullSchedule={displayedFullSchedule}
            weekKey={weekKey}
            weekNumber={currentWeekInfo.week}
            currentDate={currentDate}
            vacations={vacations}
            isAdmin={isAdmin}
            onFocusInGrid={focusDoctorInGrid}
            onManageVacations={(code) => {
              setDoctorSheet(null)
              setSelectedDoctorForVacations(code)
              setVacationsModalOpen(true)
            }}
          />
        </Suspense>
      )}
      {/* Main Content Area — native overflow so mobile pan-x/pan-y works in Global */}
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col",
          activeTab !== "all" && "overflow-y-auto overscroll-y-contain",
        )}
      >
          <div
            className={cn(
              isGlobalView ? "flex min-h-0 flex-1 flex-col p-2 pb-1 md:p-3 md:pb-2" : "p-3 pb-6 md:p-4",
            )}
          >
            <div
              className={cn(
                "sticky top-0 z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/95 shadow-sm backdrop-blur-md transition-all",
                compactHeader ? "mb-1.5 p-1.5" : "mb-3 p-2.5 md:p-3",
              )}
            >
              {/* Left: Branding & Role Badge */}
              <div className="flex items-center gap-2">
                <CardiomaineMark size={30} tight className="shrink-0 rounded-md bg-[#fff] md:hidden" />
                {/*
                  Le nom reste dans l'arbre d'accessibilité sous `sm`, où il est
                  masqué visuellement : la marque seule ne l'énonce pas.
                */}
                <div className="sr-only sm:not-sr-only sm:flex flex-col min-w-0">
                  <h1 className="text-base font-bold leading-tight tracking-tight text-slate-900">
                    {APP_TABS.find((t) => t.id === selectedTab)?.label}
                  </h1>
                  <span className="text-xs text-slate-500">{isAdmin ? "Administration" : "Espace praticien"}</span>
                </div>
              </div>

              {/* Week Navigator Pill */}
              <div className="flex items-center gap-1 bg-slate-50/80 p-0.5 rounded-xl border border-slate-200/80">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={prevWeek}
                  className="h-7 w-7 rounded-lg text-slate-700 hover:bg-white hover:text-slate-900"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <div className="px-1 text-center min-w-[70px]">
                  <span className="text-xs font-extrabold text-slate-900 tracking-tight">
                    S{currentWeekInfo.week}
                  </span>
                  <span className="hidden sm:inline text-[10px] text-slate-500 ml-1 font-medium">
                    ({currentWeekInfo.year})
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={nextWeek}
                  className="h-7 w-7 rounded-lg text-slate-700 hover:bg-white hover:text-slate-900"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                {/* Petit agenda : choisir la semaine en cliquant sur un jour */}
                <Popover open={weekPickerOpen} onOpenChange={setWeekPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Choisir une semaine"
                      aria-label="Choisir une semaine"
                      className="h-7 w-7 rounded-lg text-blue-600 hover:bg-blue-50"
                    >
                      <CalendarIcon className="h-3.5 w-3.5" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="center" className="w-auto p-0">
                    {(() => {
                      const monday = new Date(currentDate)
                      monday.setHours(12, 0, 0, 0)
                      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
                      const sunday = new Date(monday)
                      sunday.setDate(monday.getDate() + 6)
                      return (
                        <WeekPickerCalendar
                          locale={frLocale}
                          weekStartsOn={1}
                          ISOWeek
                          showWeekNumber
                          defaultMonth={currentDate}
                          modifiers={{ semaineAffichee: { from: monday, to: sunday } }}
                          modifiersClassNames={{
                            semaineAffichee: "bg-blue-100 text-blue-900 font-bold rounded-none",
                          }}
                          onDayClick={(day) => {
                            setCurrentDate(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12))
                            setWeekPickerOpen(false)
                          }}
                        />
                      )
                    })()}
                    <div className="border-t p-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 w-full text-xs font-bold"
                        onClick={() => {
                          goToToday()
                          setWeekPickerOpen(false)
                        }}
                      >
                        Semaine actuelle
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              {/* Warnings / Solver proposals warnings */}
              {(() => {
                const actionableWarnings = generatedScheduleWarnings.filter(
                  (w) =>
                    !/historical_patterns\s*:.*non reconnu/i.test(w) &&
                    !/non disponible.*vacances\/congé/i.test(w) &&
                    !/^FV\s*:.*non disponible/i.test(w),
                )
                if (actionableWarnings.length === 0 || compactHeader) return null
                return (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1.5 border-yellow-300 bg-yellow-50 px-2 text-[11px] font-bold text-yellow-900 hover:bg-yellow-100"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-yellow-600" />
                        {actionableWarnings.length} alerte{actionableWarnings.length > 1 ? "s" : ""}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="max-h-80 w-80 overflow-y-auto p-3">
                      <p className="mb-1 text-xs font-bold text-yellow-900">Alertes de génération :</p>
                      <ul className="list-inside list-disc text-[11px] text-yellow-800">
                        {actionableWarnings.map((warning, i) => (
                          <li key={i} className="mb-1">{warning}</li>
                        ))}
                      </ul>
                    </PopoverContent>
                  </Popover>
                )
              })()}

              {/* Right Side Actions */}
              <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5">
                <div className="hidden 2xl:block">
                  <LiveClock />
                </div>
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  aria-label="Rechercher"
                  className="flex h-8 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 lg:w-60"
                >
                  <Search className="size-4 shrink-0" />
                  <span className="hidden flex-1 whitespace-nowrap text-left lg:inline">Médecin, activité, date…</span>
                  <kbd className="hidden whitespace-nowrap text-[11px] lg:inline">Ctrl K</kbd>
                </button>
                <NotificationsBell items={notifications} />

                {/* Non-Admin Menu & Controls */}
                {!isAdmin && (
                  <div className="flex items-center gap-1.5">
                    {/* Highlight My Shifts toggle in Global View */}
                    {isGlobalView && (
                      <Button
                        variant={highlightMyShifts ? "default" : "outline"}
                        size="sm"
                        onClick={() => setHighlightMyShifts((v) => !v)}
                        className={cn(
                          "h-7 gap-1 text-[11px] font-bold transition-all",
                          highlightMyShifts
                            ? "bg-blue-600 text-white hover:bg-blue-700 shadow-xs"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                        )}
                        title="Mettre en surbrillance mes créneaux dans la grille globale"
                      >
                        {highlightMyShifts ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                        <span className="hidden sm:inline">Mes créneaux</span>
                      </Button>
                    )}

                    {canViewAtlNight && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                        onClick={() => setAtlNightModalOpen(true)}
                        title={atlNightReadOnly ? "Consulter le calendrier des astreintes de nuit" : "Modifier le calendrier des astreintes de nuit"}
                      >
                        <Moon className="mr-1 h-3.5 w-3.5 shrink-0 !text-slate-900" strokeWidth={2.25} />
                        <span className="hidden sm:inline">Astreinte nuit</span>
                      </Button>
                    )}

                    {canViewNct && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                        onClick={() => setNctModalOpen(true)}
                        title="Consulter le calendrier NCT"
                      >
                        <CalendarDays className="mr-1 h-3.5 w-3.5 shrink-0 !text-slate-900" strokeWidth={2.25} />
                        <span className="hidden sm:inline">NCT</span>
                      </Button>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 border-emerald-300 bg-emerald-50 px-2 text-[11px] font-semibold !text-emerald-800 hover:bg-emerald-100 hover:!text-emerald-900"
                      onClick={() => setShowGuardPicks(true)}
                      title="Gardes WE et jours fériés"
                    >
                      <CalendarCheck2 className="mr-1 h-3.5 w-3.5 shrink-0 !text-emerald-700" strokeWidth={2.25} />
                      <span className="hidden sm:inline">Gardes WE</span>
                    </Button>
                  </div>
                )}

                {/* Admin Menu & Toolbar */}
                {isAdmin && (
                  <>
                    {(
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-[11px] font-bold"
                        onClick={() => setToolbarExpanded((v) => !v)}
                        title={toolbarExpanded ? "Réduire la barre d’outils" : "Afficher tous les outils"}
                      >
                        {toolbarExpanded ? "Réduire" : "Outils"}
                        {Math.max(inboxTotal, pendingRequests.length) > 0 && !toolbarExpanded && (
                          <span className="ml-1 rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
                            {Math.max(inboxTotal, pendingRequests.length)}
                          </span>
                        )}
                      </Button>
                    )}
                    {/* Barre repliée : le bouton reste accessible sans ouvrir « Outils » */}
                    {!toolbarExpanded && hasSolverProposals && clearProposalsButton}
                    {toolbarExpanded && (
                      <div className="flex max-w-full flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            realtimeStatus === "live"
                              ? "bg-emerald-50 text-emerald-700"
                              : realtimeStatus === "error"
                                ? "bg-red-50 text-red-700"
                                : "bg-slate-100 text-slate-500"
                          }`}
                          title="Synchronisation Realtime entre admins"
                        >
                          {realtimeStatus === "live" ? (
                            <Wifi className="h-3 w-3" />
                          ) : (
                            <WifiOff className="h-3 w-3" />
                          )}
                          <span className="hidden lg:inline">
                            {realtimeStatus === "live"
                              ? "Temps réel"
                              : realtimeStatus === "error"
                                ? "Hors ligne"
                                : "Connexion…"}
                          </span>
                        </span>

                        {isAdmin && connectedUsers.length > 0 && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 border-emerald-300 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                title="Utilisateurs connectés en temps réel"
                              >
                                <Users className="h-3.5 w-3.5" />
                                {connectedUsers.length}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent align="start" className="w-56 p-2">
                              <p className="mb-1 text-xs font-semibold text-slate-700">
                                Connecté{connectedUsers.length > 1 ? "s" : ""} ({connectedUsers.length}) :
                              </p>
                              <ul className="space-y-0.5 text-[11px] text-slate-600">
                                {connectedUsers.map((u) => (
                                  <li key={u} className="flex items-center gap-1.5">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                    {u}
                                  </li>
                                ))}
                              </ul>
                            </PopoverContent>
                          </Popover>
                        )}

                        <VacationsButton
                          className="!gap-1 !rounded-md !px-2 !py-1 !text-xs"
                          onClick={() => {
                            setSelectedDoctorForVacations("")
                            setVacationsModalOpen(true)
                          }}
                        />

                        <Suspense fallback={null}>
                          <GuardGenerationButton
                            weekKey={isoWeekStart}
                            vacations={vacations}
                            onGenerationComplete={(sched, warnings) => {
                              void handleGenerationComplete(sched, warnings)
                            }}
                            currentSchedule={schedule}
                          />
                        </Suspense>

                        {preGenerationSnapshot[weekKey] && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                            onClick={() => void handleDiscardProposals(weekKey)}
                            title="Revenir au planning d'avant Générer, sans valider les propositions"
                          >
                            <span className="hidden sm:inline">Retour</span>
                            <span className="sm:hidden">↩</span>
                          </Button>
                        )}

                        {clearProposalsButton}

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                          onClick={() => setNctModalOpen(true)}
                          title="Modifier le calendrier NCT (ajouter / supprimer / réaffecter une date)"
                        >
                          <CalendarDays className="mr-1 h-3.5 w-3.5 shrink-0 !text-slate-900" strokeWidth={2.25} />
                          <span className="hidden md:inline">NCT</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                          onClick={() => setAtlNightModalOpen(true)}
                          title="Calendrier des astreintes de nuit (saisie manuelle ou remplissage automatique)"
                        >
                          <Moon className="mr-1 h-3.5 w-3.5 shrink-0 !text-slate-900" strokeWidth={2.25} />
                          <span className="hidden md:inline">Astreinte nuit</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                          onClick={() => void exportWeekPdf()}
                          disabled={isExportingPdf}
                          title="Exporter la semaine en PDF"
                        >
                          <FileDown className="mr-1 h-3.5 w-3.5 shrink-0 !text-slate-900" strokeWidth={2.25} />
                          <span className="hidden md:inline">{isExportingPdf ? "…" : "PDF"}</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                          onClick={() => router.push("/protected/admin/users")}
                          title="Gestion des comptes"
                        >
                          <UserCog className="mr-1 h-3.5 w-3.5 shrink-0 !text-slate-900" strokeWidth={2.25} />
                          <span className="hidden xl:inline">Comptes</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 border-slate-300 bg-white px-2 text-[11px] font-semibold !text-slate-900 hover:bg-slate-100 hover:!text-slate-900"
                          onClick={openWorkloadStats}
                          title="Statistiques de charge mensuelles"
                        >
                          <BarChart3 className="mr-1 h-3.5 w-3.5 shrink-0 !text-slate-900" strokeWidth={2.25} />
                          <span className="hidden lg:inline">Stats</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 border-emerald-300 bg-emerald-50 px-2 text-[11px] font-semibold !text-emerald-800 hover:bg-emerald-100 hover:!text-emerald-900"
                          onClick={() => setShowGuardPicks(true)}
                          title="Gardes WE et jours fériés"
                        >
                          <CalendarCheck2 className="mr-1 h-3.5 w-3.5 shrink-0 !text-emerald-700" strokeWidth={2.25} />
                          <span className="hidden lg:inline">Gardes WE</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 border-indigo-300 bg-indigo-50 px-2 text-[11px] font-semibold !text-indigo-800 hover:bg-indigo-100 hover:!text-indigo-900"
                          onClick={() => setShowSixMonthProjection(true)}
                          title="Projection planning 6 mois via solveur"
                        >
                          <TrendingUp className="mr-1 h-3.5 w-3.5 shrink-0 !text-indigo-700" strokeWidth={2.25} />
                          <span className="hidden lg:inline">Projection</span>
                        </Button>
                      </div>
                    )}

                  </>
                )}

                {/* Practitioner Profile Dropdown */}
                <Popover open={praticienPopoverOpen} onOpenChange={setPraticienPopoverOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-2 border-slate-200 bg-white px-2.5 shadow-2xs hover:bg-slate-50 relative"
                    >
                      <div
                        className={cn(
                          "flex size-5 items-center justify-center rounded-full text-[10px] font-black text-white shadow-xs",
                          DOCTOR_COLORS[doctorCode] || "bg-blue-600",
                        )}
                      >
                        {doctorCode || "P"}
                      </div>
                      <span className="text-xs font-bold text-slate-800">
                        {formatPersonLabel(doctorCode || currentUser)}
                      </span>
                      <div className="relative" title={isAdmin ? inboxTitle || undefined : undefined}>
                        <User className="size-3.5 text-slate-400" />
                        {isAdmin ? (
                          (inboxTotal > 0 || relevantPendingCount > 0) && (
                            <span className="absolute -top-2 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white ring-1 ring-white">
                              {Math.max(inboxTotal, relevantPendingCount) > 99 ? "99+" : Math.max(inboxTotal, relevantPendingCount)}
                            </span>
                          )
                        ) : (
                          (myPrivateNote || relevantPendingCount > 0) && (
                            <span className="absolute -top-1 -right-1 flex h-2 w-2 rounded-full bg-red-500 ring-1 ring-white animate-pulse" />
                          )
                        )}
                      </div>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-56 p-1.5 shadow-xl border-slate-200 bg-white z-[120]">
                    <div className="px-2.5 py-2 border-b border-slate-100 mb-1">
                      <p className="text-xs font-extrabold text-slate-900">{formatPersonLabel(doctorCode || currentUser)}</p>
                      <p className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">Espace Praticien</p>
                    </div>
                    
                    <div className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRequestsTab("messages")
                          setShowRequests(true)
                          setPraticienPopoverOpen(false)
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <div className="flex items-center gap-2">
                          <Mail className={cn("size-4", (isAdmin ? relevantPendingCount > 0 : (myPrivateNote || relevantPendingCount > 0)) ? "text-red-500 animate-pulse" : "text-slate-400")} />
                          <span>Messages & Demandes</span>
                        </div>
                        {(isAdmin ? Math.max(inboxTotal, relevantPendingCount) > 0 : (myPrivateNote || relevantPendingCount > 0)) && (
                          <span
                            className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white shadow-sm"
                            title={isAdmin ? inboxTitle || undefined : undefined}
                          >
                            {isAdmin
                              ? Math.max(inboxTotal, relevantPendingCount)
                              : (myPrivateNote ? 1 : 0) + relevantPendingCount}
                          </span>
                        )}
                      </button>
                      
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDoctorForVacations("")
                          setVacationsModalOpen(true)
                          setPraticienPopoverOpen(false)
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Palmtree className="size-4 text-emerald-600" />
                        <span>Mes Congés & Absences</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          openWorkloadStats()
                          setPraticienPopoverOpen(false)
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <BarChart3 className="size-4 text-blue-600" />
                        <span>Statistiques de charge</span>
                      </button>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowSixMonthProjection(true)
                            setPraticienPopoverOpen(false)
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                        >
                          <TrendingUp className="size-4 text-indigo-600" />
                          <span>Projection 6 mois (Solveur)</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onChangePassword()
                          setPraticienPopoverOpen(false)
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Key className="size-4 text-indigo-600" />
                        <span>Changer de mot de passe</span>
                      </button>

                      <div className="my-1 border-t border-slate-100" />

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void onLogout()
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <LogOut className="size-4 text-red-500" />
                        <span>Se déconnecter</span>
                      </button>
                    </div>
                  </PopoverContent>
                </Popover>

                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setLearnMoreOpen(true)}
                  className={cn("text-blue-600", compactHeader ? "h-7 w-7" : "h-8 w-8")}
                >
                  <Info className={compactHeader ? "h-4 w-4" : "h-4 w-4"} />
                </Button>
              </div>
            </div>

            {/* TODAY VIEW */}
            {activeTab === "today" && (
              <TodayView
                days={DAYS}
                weekDates={weekDates}
                currentDayIndex={currentDayIndex}
                doctorCode={doctorCode}
                dayNote={schedule["Notes du jour"]?.[DAYS[currentDayIndex]]?.value?.[0] || ""}
                tasks={getAllTasksForDay(DAYS[currentDayIndex])}
                onSelectDay={goToDay}
                onShiftDay={shiftDay}
                onEditNote={() => handleNoteClick(DAYS[currentDayIndex])}
                myPrivateNote={myPrivateNote}
                isAdmin={isAdmin}
                onEditPrivateNote={() => void openPrivateNoteModal()}
                onOpenMessages={() => {
                  setRequestsTab("messages")
                  setShowRequests(true)
                }}
              />
            )}

            {(activeTab === "dashboard" || activeTab === "team" || activeTab === "month") && (
              <Suspense fallback={<p className="py-16 text-center text-sm text-slate-500">Chargement…</p>}>
                <div className="view-enter">
                  {activeTab === "dashboard" && (
                    <DashboardView
                      key={weekKey}
                      schedule={schedule}
                      fullSchedule={displayedFullSchedule}
                      weekKey={weekKey}
                      weekNumber={currentWeekInfo.week}
                      currentDate={currentDate}
                      currentDayIndex={currentDayIndex}
                      vacations={vacations}
                      conflicts={planningConflicts}
                      proposalCount={solverProposalCount}
                      isAdmin={isAdmin}
                      doctorCode={doctorCode}
                      isCellBlocked={isCellBlocked}
                      onOpenDoctor={openDoctor}
                      onOpenCell={openCell}
                      onOpenGrid={() => setActiveTab("all")}
                      onOpenVacations={() => {
                        setSelectedDoctorForVacations("")
                        setVacationsModalOpen(true)
                      }}
                    />
                  )}
                  {activeTab === "team" && (
                    <TeamView
                      schedule={schedule}
                      fullSchedule={displayedFullSchedule}
                      weekKey={weekKey}
                      currentDate={currentDate}
                      currentDayIndex={currentDayIndex}
                      vacations={vacations}
                      isAdmin={isAdmin}
                      doctorCode={doctorCode}
                      onOpenDoctor={openDoctor}
                    />
                  )}
                  {activeTab === "month" && (
                    <MonthView
                      fullSchedule={displayedFullSchedule}
                      currentDate={currentDate}
                      vacations={vacations}
                      doctorCode={doctorCode}
                      onSelectDate={(iso) => {
                        setCurrentDate(new Date(`${iso}T12:00:00`))
                        setActiveTab("today")
                      }}
                      onShiftMonth={(delta) =>
                        setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + delta, 1, 12))
                      }
                    />
                  )}
                </div>
              </Suspense>
            )}

            {/* WEEK VIEW */}
            {activeTab === "week" && (
              <WeekView
                days={DAYS}
                weekDates={weekDates}
                weekNumber={currentWeekInfo.week}
                currentDayIndex={currentDayIndex}
                doctorCode={doctorCode}
                getUserTasks={getUserTasks}
                onSelectDay={(idx) => {
                  goToDay(idx)
                  setActiveTab("today")
                }}
              />
            )}

            {/* GLOBAL VIEW */}
            {activeTab === "all" && (
              <div className="flex min-h-0 flex-1 flex-col gap-1">
                <GridToolbar
                  filter={gridFilter}
                  onChange={setGridFilter}
                  conflictCount={planningConflicts.length}
                  moving={moving?.doctor ?? null}
                  onCancelMove={cancelMove}
                />

                <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-white shadow-sm">
                  <div
                    className="pointer-events-none absolute right-0 top-0 z-20 h-full w-6 bg-gradient-to-l from-white to-transparent md:hidden"
                    aria-hidden
                  />
                  <GridContextMenu
                    isAdmin={isAdmin}
                    ownCode={doctorCode}
                    chipsOf={(row, day) => [...new Set(getCellDisplayAssignees(schedule[row]?.[day]))]}
                    isClosed={(row, day) => Boolean(schedule[row]?.[day]?.closed)}
                    canUse={(row, day) => !isCellBlocked(row, day)}
                    canMove={(row, doc) => isMovableRow(row) && isListedDoctor(doc)}
                    onEdit={handleCellClick}
                    onMove={startMove}
                    onRemove={removeFromCellDirect}
                    onFocus={focusDoctorInGrid}
                    onOpenDoctor={openDoctor}
                  >
                  <div
                    ref={gridRef}
                    {...gridDragHandlers}
                    className="planning-scroll planning-table min-h-0 flex-1 overflow-auto overscroll-contain"
                    style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-x pan-y" }}
                  >
                    <table className="w-max min-w-[700px] border-collapse text-xs table-layout-fixed md:w-full">
                      <thead className="sticky top-0 z-40 bg-slate-100 shadow-sm">
                        <tr>
                          <th className="sticky left-0 z-50 bg-slate-100 p-2 md:p-3 text-left font-bold text-slate-700 border-b border-r min-w-[120px] text-[10px] md:text-xs shadow-[4px_0_8px_-2px_rgba(0,0,0,0.15)]">
                            Activité
                          </th>
                          {DAYS.map((d, i) => (
                            <th
                              key={d}
                              title={
                                [
                                  isDateHoliday(weekDates[i]) ? `Férié : ${isDateHoliday(weekDates[i])}` : null,
                                  schoolHolidayOfDay(d) ? `Vacances scolaires zone B : ${schoolHolidayOfDay(d)?.name}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || undefined
                              }
                              className={`p-1.5 md:p-2 text-center font-medium min-w-[85px] border-r last:border-r-0 relative group whitespace-nowrap text-[11px]
                                ${d === "SAMEDI" || d === "DIMANCHE" ? "bg-slate-50/80" : "bg-white"}
                                ${schoolHolidayOfDay(d) && !isDateHoliday(weekDates[i]) ? "bg-amber-100 text-amber-900" : ""}
                                ${isDateHoliday(weekDates[i]) ? "bg-rose-100 text-rose-800 border-l-4 border-r-4 border-rose-300" : ""}
                              `}
                            >
                              <div className="text-[9px] md:text-[10px] uppercase tracking-wider">{d.slice(0, 3)}</div>
                              <div className="text-xs md:text-sm font-bold">{weekDates[i].slice(0, 5)}</div>

                              {isDateHoliday(weekDates[i]) && (
                                <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-full bg-rose-600 text-white text-[10px] px-2 py-1 rounded shadow-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50 pointer-events-none mb-1">
                                  🎉 {isDateHoliday(weekDates[i])}
                                </div>
                              )}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleRowKeys.map((rowKey, rowIndex) => {
                          const rowData = schedule[rowKey] || generateWeekSchedule(weekKey)[rowKey]
                          const rowGroup = rowGroupOf(rowKey)
                          const groupStart = groupStartingAt(visibleRowKeys, rowIndex)
                          const groupColors = rowGroup ? rowGroupScreenColors(rowGroup, isDark) : null

                          if (rowKey === "Notes du jour") {
                            return (
                              <tr key={rowKey} className="border-b last:border-0 bg-yellow-50">
                                <td className="sticky left-0 z-20 bg-yellow-50 p-2 font-bold text-yellow-700 border-r-2 border-yellow-300 text-[11px] shadow-[4px_0_8px_-2px_rgba(0,0,0,0.15)] min-w-[120px] text-[10px] md:text-xs">
                                  📝 Notes
                                </td>
                                {DAYS.map((day) => (
                                  <td
                                    key={day}
                                    className="table-cell-default p-1 text-center border-r last:border-r-0 h-10"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleNoteClick(day)}
                                      className="flex h-full w-full cursor-pointer items-center justify-center truncate rounded-md bg-yellow-100/80 px-1 text-[10px] font-medium text-slate-800 ring-1 ring-yellow-200 hover:bg-yellow-200"
                                    >
                                      {rowData[day]?.value[0] || "+ Note"}
                                    </button>
                                  </td>
                                ))}
                              </tr>
                            )
                          }

                          return (
                            <React.Fragment key={rowKey}>
                              {groupStart && (
                                <tr aria-hidden="true">
                                  <td
                                    colSpan={8}
                                    className="p-0"
                                    style={{ borderTop: `3px solid ${groupStart.accent}`, backgroundColor: rowGroupScreenColors(groupStart, isDark).label }}
                                  >
                                    <div
                                      className="sticky left-0 inline-flex items-center gap-2 px-2 py-1 text-[10px] font-extrabold tracking-[0.12em] md:text-[11px]"
                                      style={{ color: isDark ? `color-mix(in srgb, ${groupStart.accent} 45%, white)` : groupStart.accent }}
                                    >
                                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: groupStart.accent }} />
                                      {groupStart.title}
                                    </div>
                                  </td>
                                </tr>
                              )}
                              <tr
                                key={rowKey}
                                className={`border-b last:border-0 transition-colors ${rowGroup ? "hover:brightness-[0.97]" : getRowColor(rowKey)}`}
                                style={groupColors ? { backgroundColor: groupColors.tint } : undefined}
                              >
                                <td
                                  className="sticky left-0 z-20 bg-white p-2 font-medium text-slate-700 border-r-2 border-slate-300 text-[11px] truncate max-w-[140px] shadow-[4px_0_8px_-2px_rgba(0,0,0,0.15)] min-w-[120px] text-[10px] md:text-xs"
                                  style={rowGroup && groupColors ? { backgroundColor: groupColors.label, boxShadow: `inset 4px 0 0 ${rowGroup.accent}, 4px 0 8px -2px rgba(0,0,0,0.15)` } : undefined}
                                >
                                  <span className="mr-1 inline-block w-4 text-center">
                                    {/* @ts-ignore */}
                                    {ACTIVITY_ICONS[
                                      Object.keys(ACTIVITY_ICONS).find((k) => rowKey.includes(k)) || ""
                                    ] || "•"}
                                  </span>
                                  {rowKey.replace("Matin - ", "").replace("Apm - ", "").replace("Hors site - ", "")}
                                </td>
                                {DAYS.map((day, dayIndex) => {
                                  const cellData: CellData = rowData?.[day] ?? {
                                    value: [],
                                    type: "empty",
                                    status: "validated",
                                  }
                                  const displayAssignees = getCellDisplayAssignees(cellData)
                                  const isSelected = selectedCell?.row === rowKey && selectedCell?.day === day
                                  const isWeekend = day === "SAMEDI" || day === "DIMANCHE"
                                  const isPending =
                                    cellData.status === "pending" || cellData.request?.status === "pending"
                                  const isSolverProposal = isSolverProposalCell(rowKey, cellData)
                                  const isChangeRequestPending = Boolean(
                                    isPending && cellData.request && !isSolverProposal,
                                  )

                                  const holidayName = isDateHoliday(weekDates[dayIndex])
                                  const isHoliday = !!holidayName
                                  const schoolHoliday = !isHoliday ? schoolHolidayOfDay(day) : null
                                  const isRestrictedHoliday = isHoliday && !isAllowedOnHoliday(rowKey)
                                  const cellBlocked = isCellBlocked(rowKey, day)
                                  // Hors site inoccupé hors de ses jours d'affectation : grisé mais modifiable
                                  const idleHorsSite =
                                    !cellBlocked && isIdleHorsSiteGrey(rowKey, day, displayAssignees.length > 0)
                                  const isMyShift = Boolean(highlightMyShifts && doctorCode && displayAssignees.includes(doctorCode))
                                  // Fermée temporairement par l'admin : couleur distincte, cliquable pour rouvrir
                                  const tempClosed = !cellBlocked && Boolean(cellData.closed)

                                  return (
                                    <td
                                      key={`${rowKey}-${day}`}
                                      data-row={rowKey}
                                      data-day={day}
                                      className={cn(
                                        "border border-gray-300 p-1 min-h-[60px] h-auto relative group min-w-[85px] text-[11px] align-middle transition-all duration-150",
                                        cellBlocked
                                          ? "bg-black cursor-not-allowed opacity-40"
                                          : "cursor-pointer hover:bg-gray-50",
                                        isHoliday && "bg-rose-50 border-l-4 border-r-4 border-rose-300",
                                        schoolHoliday && !cellBlocked && "bg-amber-50",
                                        idleHorsSite && "bg-slate-300/80 hover:bg-slate-300",
                                        tempClosed &&
                                          "bg-stone-300 hover:bg-stone-300/80 bg-[repeating-linear-gradient(45deg,transparent_0_6px,rgba(120,113,108,0.18)_6px_12px)]",
                                        isMyShift && !cellBlocked && "bg-blue-100/90 ring-2 ring-blue-600 shadow-sm z-10 font-bold",
                                        // Proposition solveur « Générer » — distincte des fixes (validated)
                                        // et des demandes de changement (anneau orange sur badge).
                                        isSolverProposal &&
                                          !cellBlocked &&
                                          !isMyShift &&
                                          "bg-violet-50/90 ring-2 ring-inset ring-violet-400/70",
                                        isChangeRequestPending &&
                                          !cellBlocked &&
                                          !isSolverProposal &&
                                          !isMyShift &&
                                          "bg-orange-50/60",
                                      )}
                                      onClick={() => {
                                        if (moving) {
                                          markDropTargets(null)
                                          applyMove({ doctor: moving.doctor, from: { row: moving.row, day: moving.day }, to: { row: rowKey, day } })
                                          return
                                        }
                                        if (!cellBlocked && !isRestrictedHoliday) {
                                          handleCellClick(rowKey, day)
                                        }
                                      }}
                                      title={
                                        holidayName ||
                                        (schoolHoliday ? `Vacances scolaires zone B : ${schoolHoliday.name}` : "") ||
                                        (tempClosed ? "Case fermée temporairement" + (isAdmin ? " — cliquer pour rouvrir" : "") : "") ||
                                        (idleHorsSite ? "Hors jour d'affectation — cliquer pour saisir" : "") ||
                                        (cellBlocked
                                          ? "Case bloquée"
                                          : isSolverProposal
                                            ? "Proposition Générer — à valider"
                                            : isChangeRequestPending
                                              ? "Demande de changement en attente"
                                              : "")
                                      }
                                    >
                                      {isOffSiteRow(rowKey) &&
                                        displayAssignees.length > 0 &&
                                        !cellBlocked && (
                                          <span
                                            className="pointer-events-none absolute left-0.5 top-0.5 z-[1] rounded bg-sky-600 px-1 py-px text-[8px] font-bold uppercase leading-none tracking-wide text-white shadow-sm"
                                            title={`Hors site : ${
                                              OFF_SITE_SLOT_LABELS[
                                                offSiteSlotOf(schedule, rowKey, day) || "day"
                                              ]
                                            }`}
                                          >
                                            {
                                              OFF_SITE_SLOT_BADGES[
                                                offSiteSlotOf(schedule, rowKey, day) || "day"
                                              ]
                                            }
                                          </span>
                                        )}
                                      {isSolverProposal && !cellBlocked && (
                                        <span
                                          className="pointer-events-none absolute right-0.5 top-0.5 z-[1] rounded bg-violet-600 px-1 py-px text-[8px] font-bold uppercase leading-none tracking-wide text-white shadow-sm"
                                          aria-hidden
                                        >
                                          Prop.
                                        </span>
                                      )}
                                      {tempClosed && (
                                        <div className="flex h-full items-center justify-center">
                                          <span className="rounded bg-stone-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                                            Fermée
                                          </span>
                                        </div>
                                      )}
                                      {/* Existing cell content (initiales + remplaçant) */}
                                      {!cellBlocked && !tempClosed && (
                                        <div className="flex flex-wrap gap-0.5 justify-center items-center content-center h-full max-h-full overflow-visible">
                                          {[...new Set(displayAssignees)].map((doc: string) => {
                                            const dayDate = new Date(`${isoWeekStart}T12:00:00`)
                                            dayDate.setDate(dayDate.getDate() + dayIndex)
                                            const dateStr = dayDate.toISOString().split("T")[0]
                                            const listed = isListedDoctor(doc)
                                            const vacationConflict = listed
                                              ? detectConflict(doc, dateStr, rowKey, vacations)
                                              : { hasConflict: false as const }
                                            const ruleReason = listed
                                              ? ruleConflicts.get(ruleConflictKey(rowKey, day, doc))
                                              : undefined
                                            const conflict = vacationConflict.hasConflict
                                              ? vacationConflict
                                              : ruleReason
                                                ? { hasConflict: true as const, message: ruleReason }
                                                : { hasConflict: false as const }
                                            const label = listed
                                              ? formatDoctorWithDoublon(schedule, day, doc, rowKey)
                                              : doc

                                            return (
                                              <Badge
                                                key={doc}
                                                data-doc={doc}
                                                draggable={isAdmin && listed && isMovableRow(rowKey)}
                                                className={`grid-chip ${gridFilter.doctor && gridFilter.doctor !== doc ? "opacity-20" : ""} ${gridFilter.doctor === doc ? "ring-2 ring-blue-500 ring-offset-1" : ""}
                                                  ${
                                                    conflict.hasConflict
                                                      ? "bg-red-500 ring-2 ring-red-300"
                                                      : listed
                                                        ? DOCTOR_COLORS[doc] || "bg-slate-500"
                                                        : "bg-amber-600"
                                                  } text-white border-none px-1.5 py-0 text-[10px] h-5 max-w-[96px] truncate justify-center
                                                  ${isChangeRequestPending && cellData.request?.requester === doc ? "ring-2 ring-orange-400" : ""}
                                                  ${isSolverProposal && !conflict.hasConflict ? "ring-1 ring-violet-300/80 border border-dashed border-white/50" : ""}
                                                `}
                                                title={
                                                  conflict.message ||
                                                  (isSolverProposal
                                                    ? `Proposition Générer : ${doc}`
                                                    : listed
                                                      ? label.includes("²")
                                                        ? sisterRoomForDoublon(rowKey)
                                                          ? `${doc} en doublon (les deux salles)`
                                                          : `${doc} en doublon (même case)`
                                                        : label !== doc
                                                          ? label
                                                          : doc
                                                      : `Remplaçant : ${doc}`)
                                                }
                                              >
                                                {label}
                                              </Badge>
                                            )
                                          })}
                                        </div>
                                      )}
                                    </td>
                                  )
                                })}
                              </tr>
                            </React.Fragment>
                          )
                        })}
                      </tbody>
                    </table>
                    {visibleRowKeys.length === 0 && (
                      <p className="p-8 text-center text-sm text-slate-600">
                        {gridFilter.onlyConflicts ? "Aucun conflit avec ces filtres." : "Aucune ligne avec ces filtres."}
                      </p>
                    )}
                  </div>
                  </GridContextMenu>
                </div>
              </div>
            )}
          </div>
      </div>

      <MobileNav tab={selectedTab} onTab={setActiveTab} />

      {/* Doctor Selection Modal (Bottom Sheet style) */}
      {selectedCell && (
        <div data-app-modal className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-t-2xl bg-white p-4 shadow-2xl animate-in slide-in-from-bottom">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">
                  {isAdmin ? "Modifier l'affectation" : "Consulter l'affectation"}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedCell.day} - {selectedCell.row}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setSelectedCell(null)}>
                <X className="size-5" />
              </Button>
            </div>

            <div className="mb-4 flex flex-wrap gap-2 min-h-[40px] p-2 bg-slate-50 rounded-lg border border-slate-100">
              {getCellDisplayAssignees(schedule[selectedCell.row]?.[selectedCell.day]).length === 0 && (
                <span className="text-slate-400 text-sm italic self-center">Aucun médecin sélectionné</span>
              )}
              {[...new Set(getCellDisplayAssignees(schedule[selectedCell.row]?.[selectedCell.day]))].map(
                (doc) => {
                  const listed = isListedDoctor(doc)
                  const values = schedule[selectedCell.row]?.[selectedCell.day]?.value || []
                  const firstIndex = values.indexOf(doc)
                  const occ = values.filter((d) => d === doc).length
                  const sister = sisterRoomForDoublon(selectedCell.row)
                  const onSister =
                    Boolean(sister) &&
                    (schedule[sister!]?.[selectedCell.day]?.value || []).includes(doc)
                  const isRoomDoublon = Boolean(sister && onSister)
                  const isSameCellDoublon =
                    listed && occ >= 2 && isDoublonEligibleRow(selectedCell.row)
                  const label = listed
                    ? formatDoctorWithDoublon(
                        schedule,
                        selectedCell.day,
                        doc,
                        selectedCell.row,
                      )
                    : doc
                  return (
                    <div
                      key={doc}
                      title={
                        listed
                          ? isSameCellDoublon
                            ? `${doc} en doublon (même case)`
                            : isRoomDoublon
                              ? `${doc} en doublon (les deux salles)`
                              : label !== doc
                                ? label
                                : doc
                          : `Remplaçant : ${doc}`
                      }
                      className={`flex items-center gap-1 pl-2 pr-1 py-1 rounded-md text-white text-sm font-bold shadow-sm ${
                        listed ? DOCTOR_COLORS[doc] || "bg-gray-500" : "bg-amber-600"
                      }`}
                    >
                      {!listed && <span className="text-[10px] font-normal opacity-90">Rpl</span>}
                      <span className="max-w-[160px] truncate">{label}</span>
                      {isAdmin && firstIndex >= 0 && (
                        <button
                          onClick={() => {
                            // Retirer toutes les occurrences (doublon → une action)
                            if (!selectedCell) return
                            const cell = schedule[selectedCell.row]?.[selectedCell.day]
                            if (!cell) return
                            patchSelectedCell((c) =>
                              removeDoctorFromCellData(c, doc, adminEditsAreValidated(currentUser) ? "validated" : "pending"),
                            )
                          }}
                          className="ml-1 hover:bg-black/20 rounded-full p-0.5"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </div>
                  )
                },
              )}
            </div>

            {isAdmin && schedule[selectedCell.row]?.[selectedCell.day]?.closed ? (
              <div className="mb-4 rounded-lg border border-stone-300 bg-stone-200/80 p-3 text-center">
                <p className="text-sm font-bold text-stone-700">Case fermée temporairement</p>
                <p className="mt-0.5 text-[11px] text-stone-600">
                  Aucun médecin ne peut y être affecté ni proposé tant qu’elle est fermée.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-2 w-full border-stone-400 text-stone-800 hover:bg-stone-100"
                  onClick={toggleSelectedCellClosed}
                >
                  <Unlock className="mr-2 size-4" />
                  Rouvrir la case
                </Button>
              </div>
            ) : isAdmin ? (
              <>
                <div className="grid grid-cols-4 gap-2 mb-3 max-h-[220px] overflow-y-auto">
                  {DOCTORS.map((doc) => {
                    const occ =
                      schedule && selectedCell
                        ? countDoctorInCell(schedule, selectedCell.row, selectedCell.day, doc)
                        : 0
                    const sister =
                      selectedCell ? sisterRoomForDoublon(selectedCell.row) : null
                    const onSister =
                      Boolean(sister && schedule) &&
                      (schedule![sister!]?.[selectedCell!.day]?.value || []).includes(doc)
                    const canPromoteSameCell =
                      Boolean(selectedCell && isDoublonEligibleRow(selectedCell.row) && occ === 1)
                    const canPromoteSister =
                      Boolean(sister && occ === 1 && !onSister && isListedDoctor(doc))
                    const canPromoteDoublon = canPromoteSameCell || canPromoteSister
                    const fullyInCell =
                      occ >= 2 || (occ >= 1 && onSister) || (occ >= 1 && !canPromoteDoublon)

                    // Ligne réellement visée par le clic : la case courante, ou la
                    // **salle sœur** quand le clic promeut un doublon inter-salles.
                    // Sans ça la pastille restait active, et le refus n'arrivait
                    // qu'après le clic, sous forme de toast.
                    const targetRow =
                      canPromoteSister && sister ? sister : selectedCell?.row
                    // Le doublon dans la même case ne revalide pas le créneau
                    // (le médecin y est déjà) — rien à vérifier.
                    const shouldValidate = occ === 0 || canPromoteSister
                    let blockReason: string | undefined
                    if (shouldValidate && selectedCell && schedule && targetRow) {
                      const dateStr = dateStrForWeekDay(weekKey, selectedCell.day)
                      if (dateStr) {
                        const v = canAssignDoctor(doc, dateStr, targetRow, vacations, {
                          schedule,
                          day: selectedCell.day,
                        })
                        if (!v.allowed) {
                          blockReason =
                            v.reason ||
                            (targetRow === selectedCell.row
                              ? "Assignation impossible sur cette case."
                              : `Assignation impossible sur ${targetRow}.`)
                        }
                      }
                    }
                    // Admin : une règle non respectée n'est qu'un avertissement (affectation
                    // forcée) — seul le congé bloque vraiment (consigne 19/11/2026).
                    const onLeave =
                      Boolean(blockReason) &&
                      Boolean(selectedCell) &&
                      isOnLeave(
                        schedule ?? undefined,
                        doc,
                        selectedCell?.day ?? "",
                        selectedCell ? dateStrForWeekDay(weekKey, selectedCell.day) : null,
                        vacations,
                      )
                    const forceable = Boolean(blockReason) && isAdmin && !onLeave && !fullyInCell
                    const blocked = Boolean(blockReason) && !forceable
                    const isBlocked = fullyInCell || blocked
                    const tooltip =
                      (forceable ? `⚠ ${blockReason} — cliquer pour forcer l’affectation` : blockReason) ||
                      (occ >= 2 || (occ >= 1 && onSister)
                        ? "Déjà en doublon"
                        : canPromoteSameCell
                          ? `Cliquer pour doublon ${doc}² (même case)`
                          : canPromoteSister
                            ? `Cliquer pour doublon ${doc}² (aussi sur ${sister})`
                            : occ >= 1
                              ? "Déjà dans la case"
                              : undefined)

                    return (
                      <button
                        key={doc}
                        type="button"
                        // `aria-disabled` plutôt que `disabled` : un bouton
                        // désactivé ne reçoit pas les événements de survol, et
                        // son infobulle native ne s'affiche donc pas — or c'est
                        // précisément là qu'il faut pouvoir lire le motif du
                        // blocage. Le clic est neutralisé dans le handler.
                        onClick={() => {
                          if (isBlocked) {
                            // Sur tablette il n'y a pas de survol : un appui sur
                            // une pastille bloquée affiche le motif plutôt que
                            // de ne rien faire.
                            if (tooltip) toast.info(tooltip)
                            return
                          }
                          if (forceable) {
                            addDoctorToCell(doc, { force: true })
                            return
                          }
                          addDoctorToCell(doc)
                        }}
                        aria-disabled={isBlocked}
                        title={tooltip}
                        className={`
                      flex h-10 items-center justify-center rounded-lg font-bold transition-all
                      ${
                        isBlocked
                          ? "opacity-40 cursor-not-allowed bg-slate-100 text-slate-400"
                          : forceable
                            ? "bg-amber-50 border border-dashed border-amber-400 text-amber-800 hover:bg-amber-100 shadow-sm active:scale-95"
                            : canPromoteDoublon
                            ? "bg-sky-50 border border-sky-300 text-sky-900 hover:bg-sky-100 shadow-sm active:scale-95"
                            : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-sm active:scale-95"
                      }
                    `}
                      >
                        <div className={`mr-2 size-2 rounded-full ${DOCTOR_COLORS[doc]}`} />
                        {appendSpecialDoctorLabel(
                          canPromoteDoublon ? `${doc}²` : doc,
                          selectedCell?.row || "",
                          selectedCell?.day || "",
                          doc,
                        )}
                      </button>
                    )
                  })}
                </div>
                {selectedCell && isVisiteRow(selectedCell.row) && !isWeekendDay(selectedCell.day) && (
                  <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50/80 p-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Label
                          htmlFor="visite-spread"
                          className="text-xs font-medium text-emerald-900"
                        >
                          Reporter sur toute la semaine
                        </Label>
                        <p className="mt-0.5 text-[11px] leading-snug text-emerald-800">
                          {spreadVisiteToWeek
                            ? "Activé : la saisie s’applique du lundi au vendredi."
                            : "La saisie ne change que ce jour ; les autres jours restent inchangés."}
                        </p>
                      </div>
                      <Switch
                        id="visite-spread"
                        checked={spreadVisiteToWeek}
                        onCheckedChange={setSpreadVisiteToWeek}
                        disabled={!isAdmin}
                      />
                    </div>
                  </div>
                )}
                {selectedCell && isOffSiteRow(selectedCell.row) && (
                  <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50/80 p-2">
                    <Label className="text-xs font-medium text-sky-900">
                      Créneau hors site
                    </Label>
                    <p className="mt-0.5 text-[11px] leading-snug text-sky-800">
                      Détermine la disponibilité sur l’autre demi-journée.
                    </p>
                    <div className="mt-1.5 flex gap-1.5">
                      {OFF_SITE_SLOT_ORDER.map((slot) => {
                        const current = schedule
                          ? offSiteSlotOf(schedule, selectedCell.row, selectedCell.day)
                          : null
                        const active = current === slot
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={!isAdmin}
                            onClick={() => changeOffSiteSlot(slot)}
                            className={`h-9 flex-1 rounded-md border text-xs font-bold transition-all ${
                              active
                                ? "border-sky-500 bg-sky-600 text-white shadow-sm"
                                : "border-sky-200 bg-white text-sky-900 hover:bg-sky-100"
                            } ${!isAdmin ? "cursor-not-allowed opacity-50" : "active:scale-95"}`}
                          >
                            {OFF_SITE_SLOT_LABELS[slot]}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
                <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/80 p-2">
                  <Label htmlFor="remplacant-input" className="text-xs font-medium text-amber-900">
                    Remplaçant (texte libre)
                  </Label>
                  <div className="mt-1 flex gap-2">
                    <input
                      id="remplacant-input"
                      type="text"
                      value={remplacantInput}
                      onChange={(e) => setRemplacantInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault()
                          addRemplacantToCell()
                        }
                      }}
                      placeholder="Ex. Dr Martin"
                      maxLength={40}
                      className="h-9 flex-1 rounded-md border border-amber-200 bg-white px-2 text-sm text-slate-800 outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-300"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 border-amber-300 text-amber-900 hover:bg-amber-100"
                      onClick={addRemplacantToCell}
                    >
                      Ajouter
                    </Button>
                  </div>
                </div>
                {(schedule?.[selectedCell.row]?.[selectedCell.day]?.value?.length ?? 0) > 0 ? (
                  <p className="mb-4 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-center text-xs text-stone-500">
                    <Lock className="mr-1 inline size-3" />
                    Fermeture temporaire possible uniquement sur une case vide.
                  </p>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="mb-4 w-full border-stone-300 bg-stone-100 text-stone-700 hover:bg-stone-200"
                    onClick={toggleSelectedCellClosed}
                    title="La case est affichée « Fermée » jusqu’à sa réouverture"
                  >
                    <Lock className="mr-2 size-4" />
                    Fermer temporairement la case
                  </Button>
                )}
              </>
            ) : (
              <div className="mb-4 text-center text-sm text-slate-500 py-2">
                Mode lecture. Utilisez le bouton ci-dessous pour demander un changement.
              </div>
            )}

            <div className="flex flex-col gap-2">
              {isAdmin && (
                <Button
                  className={`w-full ${
                    schedule[selectedCell.row][selectedCell.day].status === "pending"
                      ? "bg-green-600 hover:bg-green-700 animate-pulse"
                      : "bg-blue-600 hover:bg-blue-700"
                  }`}
                  onClick={validateCell}
                >
                  {schedule[selectedCell.row][selectedCell.day].status === "pending" ? (
                    <>
                      <CheckCircle2 className="mr-2 size-4" />
                      {isSolverProposalCell(
                        selectedCell.row,
                        schedule[selectedCell.row][selectedCell.day],
                      )
                        ? "Valider la proposition"
                        : "Valider la demande"}
                    </>
                  ) : (
                    <>
                      <Check className="mr-2 size-4" />
                      OK
                    </>
                  )}
                </Button>
              )}
              {!isAdmin && (
                <button
                  onClick={() => {
                    setRequestedDoctor("")
                    setReason("")
                    setRequestModal({
                      open: true,
                      row: selectedCell.row,
                      day: selectedCell.day,
                      currentDoctor: schedule[selectedCell.row][selectedCell.day].value[0],
                    })
                    setSelectedCell(null)
                  }}
                  className="w-full py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-sm font-medium transition-colors"
                >
                  Demander un changement
                </button>
              )}
              <Button variant="outline" className="w-full bg-transparent" onClick={() => setSelectedCell(null)}>
                Fermer
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modale demande de changement (médecin) */}
      {requestModal.open && (
        <div data-app-modal className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white p-6 rounded-xl max-w-md w-full shadow-2xl">
            <h3 className="text-lg font-bold mb-2">Demander un changement</h3>
            {requestModal.row && requestModal.day ? (
              <p className="text-sm text-gray-600 mb-4">
                {requestModal.day} – {requestModal.row}
                {requestModal.currentDoctor && ` (actuellement: ${requestModal.currentDoctor})`}
              </p>
            ) : (
              <div className="mb-4 grid grid-cols-2 gap-2">
                <select
                  className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  value={requestModal.row}
                  onChange={(e) => setRequestModal((prev) => ({ ...prev, row: e.target.value }))}
                >
                  <option value="">Ligne…</option>
                  {Object.keys(schedule)
                    .filter((r) => r !== "Notes du jour" && r !== "Congés")
                    .map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                </select>
                <select
                  className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  value={requestModal.day}
                  onChange={(e) => setRequestModal((prev) => ({ ...prev, day: e.target.value }))}
                >
                  <option value="">Jour…</option>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
            )}
            {!isAdmin && requestModal.row && requestModal.day && schedule && (
              (() => {
                const cellVals = schedule[requestModal.row]?.[requestModal.day]?.value || []
                const isTenant = Boolean(doctorCode && cellVals.includes(doctorCode))
                if (!isTenant) {
                  return (
                    <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2 text-xs font-semibold text-red-700">
                      ⚠️ Vous n’êtes pas assigné à cette case. Seul l’occupant ({formatPersonLabel(doctorCode)}) a le droit d’en demander le changement.
                    </div>
                  )
                }
                return null
              })()
            )}
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="req-doctor-input" className="text-xs font-semibold text-slate-700">Initiales du médecin remplaçant</Label>
                <input
                  id="req-doctor-input"
                  type="text"
                  placeholder="Initiales du remplaçant (ex: P)"
                  className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  value={requestedDoctor}
                  onChange={(e) => setRequestedDoctor(e.target.value)}
                />
              </div>
              <textarea
                placeholder="Raison de la demande (optionnel)"
                className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => void submitRequest()}
                disabled={
                  isSubmitting ||
                  !requestModal.row ||
                  !requestModal.day ||
                  (!isAdmin &&
                    Boolean(
                      schedule &&
                        requestModal.row &&
                        requestModal.day &&
                        !(schedule[requestModal.row]?.[requestModal.day]?.value || []).includes(doctorCode),
                    ))
                }
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2 rounded-lg font-medium transition-colors disabled:opacity-50"
              >
                {isSubmitting ? "Envoi..." : "Envoyer"}
              </button>
              <button
                onClick={() => {
                  setRequestModal({ open: false, row: "", day: "" })
                  setRequestedDoctor("")
                  setReason("")
                }}
                className="flex-1 bg-gray-200 hover:bg-gray-300 py-2 rounded-lg font-medium transition-colors"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {privateNoteModal.open && (
        <div data-app-modal className="fixed inset-0 z-[170] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white p-6 rounded-xl max-w-md w-full shadow-2xl">
            <h3 className="text-lg font-bold mb-1">Note privée</h3>
            <p className="text-sm text-gray-600 mb-4">
              Visible uniquement par le médecin choisi et vous - {DAYS[currentDayIndex]}
            </p>
            <div className="space-y-3">
              <select
                className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-amber-500 outline-none"
                value={privateNoteModal.targetDoctor}
                onChange={(e) => void loadExistingPrivateNoteForDoctor(e.target.value)}
              >
                <option value="">Choisir un médecin…</option>
                {DOCTORS.map((doc) => (
                  <option key={doc} value={doc}>{doc}</option>
                ))}
              </select>
              <textarea
                placeholder="Note privée pour ce médecin…"
                className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-amber-500 outline-none"
                rows={4}
                value={privateNoteModal.text}
                onChange={(e) => setPrivateNoteModal((prev) => ({ ...prev, text: e.target.value }))}
              />
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => void savePrivateNote()}
                className="flex-1 bg-amber-600 hover:bg-amber-700 text-white py-2 rounded-lg font-medium transition-colors"
              >
                {privateNoteModal.text.trim() ? "Enregistrer" : "Supprimer la note"}
              </button>
              <button
                onClick={() => setPrivateNoteModal({ open: false, targetDoctor: "", text: "" })}
                className="flex-1 bg-gray-200 hover:bg-gray-300 py-2 rounded-lg font-medium transition-colors"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Panneau historique (admin) */}
      {showHistory && (
        <div data-app-modal
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="w-full max-w-lg max-h-[80vh] overflow-auto rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">Journal des modifications</h3>
                <p className="text-xs text-slate-600">
                  {weekKey} · 50 derniers changements de cellules (audit)
                </p>
              </div>
              <button
                onClick={() => setShowHistory(false)}
                className="rounded-full p-2 text-slate-700 hover:bg-gray-100"
                aria-label="Fermer"
              >
                <X className="size-5" />
              </button>
            </div>
            {historyLoading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-10 text-slate-700">
                <Loader2 className="h-6 w-6 animate-spin text-slate-800" strokeWidth={2.25} />
                <p className="text-sm font-medium">Chargement du journal…</p>
              </div>
            ) : historyRows.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-600">
                Aucune modification enregistrée pour cette semaine.
              </p>
            ) : (
              <ul className="space-y-2">
                {historyRows.map((row) => (
                  <li
                    key={row.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-sm shadow-sm"
                  >
                    <div className="font-semibold text-slate-900">
                      {row.row_key} — {row.day_name}
                    </div>
                    <div className="mt-1 text-xs text-slate-700">
                      <span className="text-slate-500">{(row.old_value || []).join(", ") || "vide"}</span>
                      {" → "}
                      <span className="font-semibold text-teal-800">
                        {(row.new_value || []).join(", ") || "vide"}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[11px] font-medium text-slate-500">
                      {row.changed_by || "?"} · {row.source || "ui"} ·{" "}
                      {new Date(row.changed_at).toLocaleString("fr-FR")}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Panneau des demandes (semaine courante) */}
      {showRequests && (
        <div data-app-modal
          className="fixed inset-0 z-[160] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setShowRequests(false)}
        >
          <div
            className="w-full max-w-lg max-h-[80vh] overflow-auto rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">Messagerie & Demandes</h3>
                <p className="text-xs text-slate-500">
                  {isAdmin ? "Vue administrateur" : "Espace Praticien"} · Semaine {weekKey}
                </p>
              </div>
              <button onClick={() => setShowRequests(false)} className="p-2 hover:bg-gray-100 rounded-full">
                <X className="size-5" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex border-b border-slate-200 mb-4">
              <button
                type="button"
                onClick={() => setRequestsTab("messages")}
                className={cn(
                  "flex-1 pb-2 text-sm font-semibold text-center border-b-2 transition-all",
                  requestsTab === "messages"
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-700"
                )}
              >
                Messages{" "}
                {isAdmin && (inboxCounts?.messagesUnread ?? 0) > 0 && (
                  <span className="ml-1 inline-block rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    {inboxCounts?.messagesUnread}
                  </span>
                )}
                {!isAdmin && myPrivateNote && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-red-500" />}
              </button>
              <button
                type="button"
                onClick={() => setRequestsTab("demandes")}
                className={cn(
                  "flex-1 pb-2 text-sm font-semibold text-center border-b-2 transition-all",
                  requestsTab === "demandes"
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-700"
                )}
              >
                Demandes {relevantPendingCount > 0 && (
                  <span className="ml-1 inline-block rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    {relevantPendingCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setRequestsTab("conges")}
                className={cn(
                  "flex-1 pb-2 text-sm font-semibold text-center border-b-2 transition-all",
                  requestsTab === "conges"
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-700"
                )}
              >
                Congés{" "}
                {isAdmin &&
                  (() => {
                    const pendingVacations = allVacationRequests.length
                      ? allVacationRequests.filter((r) => r.status === "pending").length
                      : inboxCounts?.vacationPending ?? 0
                    return pendingVacations > 0 ? (
                      <span className="ml-1 inline-block rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                        {pendingVacations}
                      </span>
                    ) : null
                  })()}
              </button>
            </div>

            {requestsTab === "conges" ? (
              <VacationRequestsPanel
                isAdmin={isAdmin}
                myRequests={myVacationRequests}
                allRequests={allVacationRequests}
                onSubmit={submitNewVacationRequest}
                onCancel={cancelMyVacationRequest}
                onDecide={decideOnVacationRequest}
              />
            ) : requestsTab === "messages" ? (
              isAdmin ? (
                <div className="space-y-4">
                  <div className="flex justify-between items-center mb-1">
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Messages privés envoyés ({dateStrForWeekDay(weekKey, DAYS[currentDayIndex])})</p>
                    <button
                      type="button"
                      onClick={() => {
                        setPrivateNoteModal({ open: true, targetDoctor: "", text: "" })
                      }}
                      className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                    >
                      + Écrire un message
                    </button>
                  </div>
                  {privateNotesList.length === 0 ? (
                    <p className="text-center py-8 text-sm text-slate-400">Aucun message privé envoyé pour ce jour.</p>
                  ) : (
                    <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                      {privateNotesList.map((n) => (
                        <div key={n.id} className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs relative">
                          <div className="flex justify-between items-center mb-1">
                            <span className="font-extrabold text-slate-900">Pour {formatPersonLabel(n.target_doctor)}</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  setPrivateNoteModal({ open: true, targetDoctor: n.target_doctor, text: n.note_text })
                                }}
                                className="text-[10px] font-bold text-amber-700 hover:text-amber-800"
                              >
                                Modifier
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const noteDate = dateStrForWeekDay(weekKey, DAYS[currentDayIndex])
                                  if (noteDate) void removePrivateNoteItem(noteDate, n.target_doctor)
                                }}
                                className="text-slate-400 hover:text-red-600 p-1 rounded transition"
                                title="Supprimer la note privée"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="text-slate-600 whitespace-pre-wrap leading-relaxed">{n.note_text}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Messages reçus des médecins (tous, toutes dates confondues) */}
                  <div className="pt-3 border-t border-slate-200">
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                      Messages privés reçus (adressés à vous)
                    </p>
                    {allDoctorMessages.length === 0 ? (
                      <p className="text-center py-6 text-sm text-slate-400">Aucun message reçu pour le moment.</p>
                    ) : (
                      <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                        {allDoctorMessages.map((m) => (
                          <div key={m.id} className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs relative">
                            <div className="flex justify-between items-center mb-1">
                              <span className="font-extrabold text-slate-900">
                                {formatPersonLabel(m.sender_doctor_code)}
                                <span className="ml-2 font-normal text-slate-500">
                                  {new Date(m.created_at).toLocaleString("fr-FR", {
                                    day: "2-digit",
                                    month: "2-digit",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => void removeDoctorMessageItem(m.id)}
                                className="text-slate-400 hover:text-red-600 p-1 rounded transition"
                                title="Supprimer ce message"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                            <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{m.message_text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {myPrivateNote ? (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-slate-800 text-sm shadow-2xs relative">
                      <div className="flex justify-between items-start mb-1.5">
                        <p className="font-extrabold text-[#1B3A5C] flex items-center gap-1.5">
                          <Mail className="size-4 text-amber-600 animate-pulse" />
                          Message de l'administrateur :
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                                  const noteDate = dateStrForWeekDay(weekKey, DAYS[currentDayIndex])
                                  if (noteDate) void removePrivateNoteItem(noteDate, doctorCode)
                                }}
                          className="text-slate-400 hover:text-red-600 p-1 rounded transition"
                          title="Supprimer le message"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed font-medium">{myPrivateNote}</div>
                    </div>
                  ) : (
                    <p className="text-center py-8 text-sm text-slate-400">Aucun message de l'administrateur aujourd'hui ({dateStrForWeekDay(weekKey, DAYS[currentDayIndex])}).</p>
                  )}

                  {/* Discussion médecin -> admin : message privé à un destinataire choisi */}
                  <div className="pt-3 border-t border-slate-200">
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                      Envoyer un message privé à un administrateur
                    </p>
                    {doctorMessages.length > 0 && (
                      <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1 mb-3">
                        {doctorMessages.map((m) => (
                          <div
                            key={m.id}
                            className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs relative"
                          >
                            <div className="flex justify-between items-center mb-1">
                              <span className="font-extrabold text-slate-900">
                                À {m.target_admin_code === "L" ? "Lucie" : formatPersonLabel(m.target_admin_code)}
                                <span className="ml-2 font-normal text-slate-500">
                                  {new Date(m.created_at).toLocaleString("fr-FR", {
                                    day: "2-digit",
                                    month: "2-digit",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => void removeDoctorMessageItem(m.id)}
                                className="text-slate-400 hover:text-red-600 p-1 rounded transition"
                                title="Supprimer ce message"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                            <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{m.message_text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="space-y-2">
                      <select
                        className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                        value={newDoctorMessageTarget}
                        onChange={(e) => setNewDoctorMessageTarget(e.target.value)}
                      >
                        <option value="">Choisir un destinataire…</option>
                        {ADMIN_RECIPIENT_CODES.map((code) => (
                          <option key={code} value={code}>
                            {code === "L" ? "Lucie" : formatPersonLabel(code)}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <textarea
                          placeholder="Votre message privé…"
                          className="flex-1 p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm resize-none"
                          rows={2}
                          value={newDoctorMessageText}
                          onChange={(e) => setNewDoctorMessageText(e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => void sendNewDoctorMessage()}
                          disabled={!newDoctorMessageText.trim() || !newDoctorMessageTarget || sendingDoctorMessage}
                          className="shrink-0 self-end rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          {sendingDoctorMessage ? "Envoi…" : "Envoyer"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            ) : (
              <div>
                {!isAdmin && (
                  <button
                    onClick={() => {
                      setShowRequests(false)
                      setRequestModal({ open: true, row: "", day: "" })
                    }}
                    className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    <Bell className="size-4" /> Nouvelle demande
                  </button>
                )}
                <button
                  onClick={() => {
                    const next = !showRequestsHistory
                    setShowRequestsHistory(next)
                    if (next) void getChangeRequestsHistory().then(setRequestsHistory)
                  }}
                  className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  <History className="size-4" />
                  {showRequestsHistory ? "Retour aux demandes actives" : "Voir l'historique archivé"}
                </button>
                {showRequestsHistory ? (
                  requestsHistory.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-400">Aucune demande archivée.</p>
                  ) : (
                    <ul className="space-y-2">
                      {requestsHistory.map((req) => (
                        <li key={req.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3 opacity-80">
                          <div className="text-sm">
                            <div className="font-medium text-slate-700">
                              {req.row_key} — {req.day_name} · {req.week_key}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {req.current_doctor || "vide"} →{" "}
                              <span className="font-semibold text-teal-700">{req.requested_doctor}</span>
                            </div>
                            <span
                              className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                req.status === "approved"
                                  ? "bg-green-100 text-green-700"
                                  : "bg-red-100 text-red-700"
                              }`}
                            >
                              {req.status === "approved" ? "Approuvée" : "Rejetée"}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )
                ) : changeRequests.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-400">Aucune demande pour cette semaine.</p>
                ) : (
                  <ul className="space-y-2">
                    {changeRequests.map((req) => (
                      <li key={req.id} className="rounded-lg border border-slate-200 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm">
                            <div className="font-medium text-slate-800">
                              {req.row_key} — {req.day_name}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {req.current_doctor || "vide"} →{" "}
                              <span className="font-semibold text-teal-700">{req.requested_doctor}</span>
                            </div>
                            {req.reason && (
                              <div className="mt-1 text-xs italic text-slate-400">« {req.reason} »</div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                req.status === "pending"
                                  ? "bg-amber-100 text-amber-700"
                                  : req.status === "approved"
                                    ? "bg-green-100 text-green-700"
                                    : "bg-red-100 text-red-700"
                              }`}
                            >
                              {req.status === "pending"
                                ? "En attente"
                                : req.status === "approved"
                                  ? "Approuvée"
                                  : "Rejetée"}
                            </span>
                            <button
                              type="button"
                              onClick={() => void removeRequest(req)}
                              className="text-slate-400 hover:text-red-600 p-1 rounded transition"
                              title="Supprimer le message"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                        {req.status === "pending" && (isAdmin || req.requested_doctor === doctorCode || req.current_doctor === doctorCode) && (
                          <div className="mt-2 flex gap-2">
                            {isAdmin && <button
                              onClick={() => void approveRequest(req)}
                              className="flex flex-1 items-center justify-center gap-1 rounded-md bg-green-600 py-1.5 text-xs font-medium text-white hover:bg-green-700"
                            >
                              <Check className="size-3" /> Approuver
                            </button>}
                            <button
                              onClick={() => void rejectRequest(req)}
                              className="flex-1 rounded-md bg-red-100 py-1.5 text-xs font-medium text-red-700 hover:bg-red-200"
                            >
                              Rejeter
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}


      {isAdmin && (
        <>
          <button
            onClick={() => setVoicePanelOpen((v) => !v)}
            className="fixed bottom-24 right-4 z-40 bg-teal-600 hover:bg-teal-700 text-white rounded-full p-3 shadow-lg md:bottom-20"
            aria-label="Panneau vocal"
          >
            <Mic className="w-6 h-6" />
          </button>
          {voicePanelOpen && (
            <div className="fixed bottom-36 right-4 z-50 w-80 max-w-[calc(100vw-32px)] bg-white rounded-xl shadow-2xl border p-4 max-h-[70vh] overflow-auto">
              <div className="flex justify-between items-center mb-2">
                <h3 className="font-bold">Panneau Vocal & Upload</h3>
                <button onClick={() => setVoicePanelOpen(false)} className="text-gray-500">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <Suspense fallback={<p className="text-sm text-slate-500">Chargement du panneau…</p>}>
                <VoiceAndUploadPanel
                  weekStartDate={isoWeekStart}
                  weekNumber={currentWeekInfo.week}
                  knownDoctors={DOCTORS}
                  currentWeekRequest={currentWeekRequest}
                  vacations={vacationPayload}
                  onCommandExecuted={(data) => applyVoiceOrUploadResult(data)}
                  onHistoryWeeksExtracted={(weeks) => {
                    setHistoryWeeks(weeks as PdfWeekExtraction[])
                    setHistoryImportOpen(true)
                  }}
                />
              </Suspense>
            </div>
          )}

          <Suspense fallback={null}>
            <HistoryImportDialog
              open={historyImportOpen}
              onOpenChange={setHistoryImportOpen}
              weeks={historyWeeks}
              currentUser={currentUser || "admin"}
              onImported={async () => {
                try {
                  const loaded = await loadFullScheduleFromDb()
                  if (loaded && typeof loaded === "object") {
                    setFullSchedule(loaded as FullSchedule)
                  }
                } catch (err) {
                  console.error("[history-import] reload failed:", err)
                }
              }}
            />
          </Suspense>
        </>
      )}

      {/* Note Modal — footer sticky pour garder Valider visible (clavier mobile) */}
      {noteModalOpen && (
        <div
          className="fixed inset-x-0 top-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          style={{ height: noteModalViewportHeight ? `${noteModalViewportHeight}px` : "100dvh" }}
          onClick={() => setNoteModalOpen(false)}
        >
          <Card
            className="relative flex max-h-full w-full max-w-md flex-col gap-0 overflow-hidden rounded-t-3xl border border-slate-200 bg-white py-0 text-slate-900 shadow-2xl sm:max-h-[min(92dvh,640px)] sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 border-b border-slate-200 bg-gradient-to-r from-sky-50 to-white px-5 py-4 pr-12">
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-2 top-2 !text-slate-700 hover:bg-slate-100 hover:!text-slate-900"
                onClick={() => setNoteModalOpen(false)}
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </Button>
              <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <span className="flex size-9 items-center justify-center rounded-xl bg-sky-100 text-sky-800 ring-1 ring-sky-200">
                  <MessageSquare className="h-4 w-4" />
                </span>
                Note — {noteDay}
              </CardTitle>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Visible par <span className="font-semibold text-slate-800">tous les utilisateurs</span> du
                planning de cette semaine (pas privée à votre session).
              </p>
            </div>
            <CardContent className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-white p-5 pb-3">
              <div className="space-y-2">
                <Label htmlFor="day-note-input" className="font-medium text-slate-800">
                  Contenu
                </Label>
                <Textarea
                  id="day-note-input"
                  value={currentNote}
                  onChange={(e) => setCurrentNote(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault()
                      saveNote()
                    }
                  }}
                  placeholder="Consigne, rappel, information pour l’équipe…"
                  className="min-h-[140px] resize-y border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400"
                  autoFocus
                />
                <p className="text-[11px] text-slate-500">
                  Ctrl/⌘ + Entrée pour valider · Fermer sans Valider annule les modifications
                </p>
              </div>
            </CardContent>
            <div className="flex shrink-0 gap-2 border-t border-slate-200 bg-white px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Button
                type="button"
                variant="outline"
                className="border-slate-300 bg-white !text-slate-900 hover:bg-slate-100"
                onClick={() => {
                  setCurrentNote("")
                }}
              >
                Effacer
              </Button>
              <Button
                type="button"
                className="h-11 flex-1 bg-sky-700 text-base font-semibold text-white hover:bg-sky-800"
                onClick={saveNote}
              >
                Valider
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Learn More Modal */}
      {learnMoreOpen && <LearnMoreModal onClose={() => setLearnMoreOpen(false)} />}

      {showWorkloadStats && (
        <Suspense fallback={null}>
          <StatsDialog
            open={showWorkloadStats}
            onOpenChange={setShowWorkloadStats}
            fullSchedule={fullSchedule}
            isAdmin={isAdmin}
            doctorCode={doctorCode || currentUser || ""}
          />
        </Suspense>
      )}

      {showGuardPicks && (
        <Suspense fallback={null}>
          <GuardCalendarDialog
            open={showGuardPicks}
            onOpenChange={setShowGuardPicks}
            isAdmin={isAdmin}
            fullSchedule={fullSchedule}
            vacations={vacations}
            defaultDate={dateStrForWeekDay(weekKey, "SAMEDI") ?? undefined}
            onSetGuard={setGuardAssignment}
          />
        </Suspense>
      )}

      {isAdmin && showSixMonthProjection && (
        <Suspense fallback={null}>
          <SixMonthProjectionDialog
            open={showSixMonthProjection}
            onOpenChange={setShowSixMonthProjection}
            currentUser={currentUser || "admin"}
            minWeekKey={formatWeekKey(new Date())}
            onGenerateWeek={generateSemesterWeek}
            onRestoreWeeks={restoreSemesterWeeks}
            onClearWeeks={clearSemesterProposals}
          />
        </Suspense>
      )}

      {/* Calendrier des astreintes ATL Nuit */}
      {(isAdmin || canViewAtlNight) && (
        <Suspense fallback={null}>
          <AtlNightCalendarModal
            readOnly={atlNightReadOnly}
            isOpen={atlNightModalOpen}
            onClose={() => setAtlNightModalOpen(false)}
            calendar={atlNightCalendar}
            defaultDate={dateStrForWeekDay(weekKey, "LUNDI") ?? undefined}
            onSave={commitAtlNightCalendar}
            planningValue={atlNightPlanningValue}
            autoFill={atlNightAutoFill}
          />
        </Suspense>
      )}

      {/* Calendrier NCT */}
      {(isAdmin || canViewNct) && (
        <Suspense fallback={null}>
          <NctCalendarModal
            readOnly={!isAdmin}
            isOpen={nctModalOpen}
            onClose={() => setNctModalOpen(false)}
            calendar={nctCalendar}
            defaultDate={dateStrForWeekDay(weekKey, "JEUDI") ?? undefined}
            onSave={commitNctCalendar}
          />
        </Suspense>
      )}

      {/* Vacations Modal */}
      <Suspense fallback={null}>
        <VacationsModal
          doctorId={selectedDoctorForVacations || currentUser || ""}
          doctorCode={doctorCode}
          isOpen={vacationsModalOpen}
          onClose={() => setVacationsModalOpen(false)}
          onVacationsUpdated={handleVacationsUpdated}
          isAdmin={isAdmin}
          weeks={fullSchedule}
        />
      </Suspense>
    </div>
    </div>
  )
}

/** Recherche, aide et raccourcis : isolés pour ne pas compliquer l'arbre principal. */
function NavigationLayer({
  search,
  help,
  onShift,
  onToday,
  onEscape,
  ...palette
}: {
  search: { open: boolean; onOpenChange: (o: boolean) => void }
  help: { open: boolean; onOpenChange: (o: boolean) => void }
  onShift: (delta: -1 | 1) => void
  onToday: () => void
  onEscape: () => void
} & Omit<React.ComponentProps<typeof CommandPalette>, "open" | "onOpenChange">) {
  useAppShortcuts({
    onSearch: () => search.onOpenChange(true),
    onHelp: () => help.onOpenChange(true),
    onTab: palette.onTab,
    onShift,
    onToday,
    onEscape,
  })
  return (
    <>
      <CommandPalette {...search} {...palette} />
      <ShortcutsDialog {...help} />
    </>
  )
}
