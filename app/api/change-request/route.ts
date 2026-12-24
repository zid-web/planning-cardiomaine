import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { DAYS, DOCTORS } from '@/lib/constants';

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const text = (key: string, max: number) => {
    const v = body?.[key];
    return typeof v === 'string' ? v.trim().slice(0, max) : '';
  };
  const week_key = text('week_key', 10);
  const day_name = text('day_name', 10);
  const row_key = text('row_key', 80);
  const slot = text('slot', 80) || null;
  // Le formulaire met tout en majuscules (« VAL ») : retrouver le code du planning (« Val »)
  const requested_doctor = DOCTORS.find((d) => d.toUpperCase() === text('requested_doctor', 20).toUpperCase()) ?? '';
  const reason = text('reason', 1000) || null;
  let current_doctor: string | null = text('current_doctor', 20) || null;

  if (!row_key || !/^\d{4}-W\d{2}$/.test(week_key) || !DAYS.includes(day_name) || !requested_doctor) {
    return NextResponse.json({ error: 'Champs manquants ou invalides' }, { status: 400 });
  }

  const adminDb = createAdminClient();
  const { data: profile } = await adminDb
    .from('profiles')
    .select('role, doctor_code')
    .eq('id', user.id)
    .single();

  const profileRole = profile?.role?.toLowerCase() || '';
  const doctorCode = profile?.doctor_code?.toUpperCase() || '';

  // Admin = rôle en base uniquement (jamais l'e-mail ni l'initiale : n'importe qui peut créer « admin@… »).
  const isAdmin = profileRole === 'admin';

  // Si l'utilisateur n'est pas admin, vérifier qu'il est bien l'occupant (locataire) de la case
  if (!isAdmin) {
    const { data: scheduleDataRow } = await adminDb
      .from('schedules')
      .select('schedule_data')
      .eq('week_key', week_key)
      .maybeSingle();

    const scheduleObj = (scheduleDataRow?.schedule_data || {}) as Record<string, Record<string, { value?: string[] }>>;
    const cellValues = scheduleObj[row_key]?.[day_name]?.value || [];
    // Code du profil en majuscules, code du planning parfois non (« Val », « Véro »)
    const tenant = doctorCode ? cellValues.find((d) => d.toUpperCase() === doctorCode) : undefined;

    if (!tenant) {
      return NextResponse.json(
        { error: "Seul le médecin occupant de la case (locataire) est autorisé à en demander le changement." },
        { status: 403 }
      );
    }
    // On ne cède que sa propre place, jamais celle d'un confrère présent sur la même case.
    current_doctor = tenant;
  }

  // Vérifier que la case n'est pas déjà en demande
  const { data: existing } = await adminDb
    .from('change_requests')
    .select('id')
    .eq('week_key', week_key)
    .eq('day_name', day_name)
    .eq('row_key', row_key)
    .eq('status', 'pending')
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ error: 'Une demande est déjà en attente pour cette case' }, { status: 409 });
  }

  const { data, error } = await adminDb
    .from('change_requests')
    .insert({
      requester_id: user.id,
      week_key,
      day_name,
      row_key,
      slot,
      current_doctor,
      requested_doctor,
      reason,
    })
    .select()
    .single();

  if (error) {
    console.error('[change-request] Insert error:', error);
    return NextResponse.json({ error: "La demande n'a pas pu être enregistrée" }, { status: 500 });
  }

  return NextResponse.json({ success: true, data });
}
