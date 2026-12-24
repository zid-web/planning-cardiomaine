import { NextRequest, NextResponse } from 'next/server';
import { getAdminCaller } from '@/lib/server-auth';
import { callSolver } from '@/lib/solver-client';

export const maxDuration = 120;

const MAX_TEXT = 4000;
const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function POST(req: NextRequest) {
  // Appel payant du backend (Claude) : réservé aux admins.
  if (!(await getAdminCaller())) {
    return NextResponse.json({ error: 'Droits administrateur requis' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return NextResponse.json({ error: 'Consigne vide' }, { status: 400 });
  if (text.length > MAX_TEXT) {
    return NextResponse.json({ error: `Consigne trop longue (${MAX_TEXT} caractères maximum)` }, { status: 413 });
  }
  if (!isIsoDate(body?.reference_date) || !Array.isArray(body?.known_doctors)) {
    return NextResponse.json({ error: 'Requête incomplète' }, { status: 400 });
  }

  // L'appli applique elle-même les consignes : seule l'interprétation est demandée.
  const result = await callSolver(
    '/voice-command',
    {
      text,
      reference_date: body.reference_date,
      known_doctors: body.known_doctors,
      current_week_request: body.current_week_request,
      interpret_only: true,
    },
    { budgetMs: 110_000 },
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
