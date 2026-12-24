import { NextRequest, NextResponse } from 'next/server';
import { getAdminCaller } from '@/lib/server-auth';
import { callSolver } from '@/lib/solver-client';
import { MAX_PDF_BYTES } from '@/lib/pdf-upload-client';

// Lecture d'un tableau dense par Claude Vision : 1 à 3 minutes.
export const maxDuration = 300;
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  // Appel payant du backend (Claude) : réservé aux admins.
  if (!(await getAdminCaller())) {
    return NextResponse.json({ error: 'Droits administrateur requis' }, { status: 403 });
  }

  const file = (await req.formData().catch(() => null))?.get('file');
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: 'Fichier PDF requis' }, { status: 400 });
  }
  if (file.size > MAX_PDF_BYTES) {
    return NextResponse.json({ error: 'PDF trop volumineux (4 Mo maximum)' }, { status: 413 });
  }
  // Contenu réel plutôt que type annoncé (certains navigateurs envoient application/octet-stream)
  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  if (!head.includes('%PDF-')) {
    return NextResponse.json({ error: 'Le fichier doit être un PDF' }, { status: 400 });
  }

  const form = new FormData();
  form.append('file', file, (file as File).name || 'planning.pdf');
  const result = await callSolver('/upload-planning-pdf', form, { budgetMs: 285_000 });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
