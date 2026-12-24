/** Run: npx tsx lib/__tests__/safe-redirect.test.ts */
import assert from "node:assert/strict"
import { safeInternalPath } from "@/lib/safe-redirect"

for (const bad of ["@evil.com", ".evil.com", "//evil.com", "/\\evil.com", "https://evil.com", "/\t/evil.com", "", null]) {
  assert.equal(safeInternalPath(bad), "/", String(bad))
}
assert.equal(safeInternalPath("/auth/reset-password-confirm"), "/auth/reset-password-confirm")
assert.equal(safeInternalPath("/protected/planning?w=1#x"), "/protected/planning?w=1#x")
console.log("✅ safe-redirect")
