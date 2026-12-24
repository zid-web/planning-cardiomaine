-- Audit du 24/12/2026 — appliqué en production le 24/12/2026 avec l'accord de l'administrateur.
-- Idempotent.

-- 1. Demandes de changement : l'appli les crée par son serveur, après vérification que le
--    demandeur occupe bien la case. L'écriture directe contournait ce contrôle.
drop policy if exists "change_requests_insert" on public.change_requests;
drop policy if exists "change_requests_update" on public.change_requests; -- doublon

-- 2. TRUNCATE ignore les règles par ligne ; TRIGGER et REFERENCES ne servent pas à l'appli.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

-- 3. Fonctions internes appelables sans raison (is_admin reste ouverte : les règles l'utilisent).
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
alter function public.update_guard_picks_updated_at() set search_path = public;
