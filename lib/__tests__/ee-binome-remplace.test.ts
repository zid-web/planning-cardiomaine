/**
 * Run: npx tsx lib/__tests__/ee-binome-remplace.test.ts
 * EE : le médecin saisi remplace le binôme actuel de l'infirmière (consigne 17/12/2026).
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { replaceNursePartnerOnEe } from "@/lib/nurse-rules"

const c = (value: string[]) => ({ value, type: "doctor" as const, status: "validated" as const })
const wk = "2027-W05" // vendredi 05/02/2027, semaine impaire : Val en EE l'après-midi

{
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - EE1"].VENDREDI = c(["Val", "Z"])
  s["Apm - EE2"].VENDREDI = c(["Val", "Z"])
  assert.equal(canAssignDoctorToSlot("B", "2027-02-05", "Apm - EE1", "VENDREDI", s, []).allowed, false, "avant : refus")
  const { schedule: o, replaced } = replaceNursePartnerOnEe(s, "Apm - EE1", "VENDREDI", "B")
  assert.deepEqual(replaced, ["Z"])
  assert.deepEqual(o["Apm - EE1"].VENDREDI.value, ["Val"], "Z retiré de la salle cible (B ajouté par l'appelant)")
  assert.deepEqual(o["Apm - EE2"].VENDREDI.value, ["Val", "B"], "même médecin sur l'autre salle")
  assert.equal(canAssignDoctorToSlot("B", "2027-02-05", "Apm - EE1", "VENDREDI", o, []).allowed, true, "après : accepté")
  console.log("✅ B remplace Z sur EE1 et EE2")
}

// Sans infirmière, ou ligne hors EE : rien n'est remplacé
{
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - EE1"].VENDREDI = c(["O"])
  assert.deepEqual(replaceNursePartnerOnEe(s, "Apm - EE1", "VENDREDI", "V").replaced, [])
  s["Apm - Stress"].VENDREDI = c(["Véro", "Z"])
  assert.deepEqual(replaceNursePartnerOnEe(s, "Apm - Stress", "VENDREDI", "B").replaced, [])
  console.log("✅ hors binôme EE : inchangé")
}
