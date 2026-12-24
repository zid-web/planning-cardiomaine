/** Run: npx tsx lib/__tests__/solver-client.test.ts */
import assert from "node:assert/strict"
import { callSolver, solverErrorMessage, solverFoundNothing } from "@/lib/solver-client"

type Reply = Response | Error
function fake(replies: Reply[]) {
  const calls: RequestInit[] = []
  const impl = (async (_url: string, init: RequestInit) => {
    calls.push(init)
    const r = replies.shift()
    if (!r || r instanceof Error) throw r ?? new Error("appel en trop")
    return r
  }) as unknown as typeof fetch
  return { impl, calls }
}
const quick = { retryDelaysMs: [1, 1] }
console.error = () => {}

async function main() {
  process.env.GUARD_API_KEY = "cle"
  {
    const f = fake([new Response("<html>Bad Gateway</html>", { status: 502 }), new Error("ECONNREFUSED"), Response.json({ a: 1 })])
    const r = await callSolver("/x", { b: 2 }, { ...quick, fetchImpl: f.impl })
    assert.deepEqual(r, { ok: true, data: { a: 1 }, status: 200 })
    assert.equal(f.calls.length, 3)
    assert.equal((f.calls[0].headers as Record<string, string>)["X-API-Key"], "cle")
  }
  {
    // Refus définitif : un seul appel, message sans page HTML
    const f = fake([new Response("<html>secret</html>", { status: 401 })])
    const r = await callSolver("/x", {}, { ...quick, fetchImpl: f.impl })
    assert.ok(!r.ok && r.status === 401 && /GUARD_API_KEY/.test(r.error) && !/html/.test(r.error))
    assert.equal(f.calls.length, 1)
  }
  {
    const f = fake([1, 2, 3].map(() => new Response("<html/>", { status: 503 })))
    const r = await callSolver("/x", {}, { ...quick, fetchImpl: f.impl })
    assert.ok(!r.ok && /démarrage/.test(r.error))
    assert.equal(f.calls.length, 3)
  }
  assert.equal(solverErrorMessage(422, JSON.stringify({ detail: [{ loc: ["body", "text"], msg: "trop long" }] })), "text : trop long")
  assert.equal(solverFoundNothing({ solve_status: "INFEASIBLE" }), true)
  assert.equal(solverFoundNothing({ solve_status: "FEASIBLE", assignments: [] }), false)
  assert.equal(solverFoundNothing({ assignments: [], warnings: ["Aucune solution trouvée par le solveur"] }), true)
  console.log("✅ solver-client")
}
void main()
