import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { makeWord } from "../src/lib/drama/word"
import { blank } from "../src/lib/drama/model"
const require = createRequire(import.meta.url)
function mock(id: string, exports: unknown) {
  const p = require.resolve(id)
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as NodeJS.Module
}
let role = "none"
mock("../src/lib/supabase/require-user", {
  requireUser: async () =>
    role === "none" ? { response: new Response(null, { status: 401 }) } : { user: { id: "user" } },
})
mock("../src/lib/supabase/workspace-access", {
  requireWorkspaceAccess: async (_id: string, k: string, a: string) =>
    k === "content" && (role === "edit" || a === "view")
      ? { workspaceId: "test", canEdit: role === "edit" }
      : null,
})
mock("../src/lib/drama/store", {
  listProjects: async (space: string) => {
    assert.equal(space, "test")
    return []
  },
})
const { GET, POST } = require("../src/app/api/drama/route")
const url = "https://test.local/api/drama"
test("role boundaries and invalid final screenplay", async () => {
  role = "none"
  assert.equal((await GET(new Request(url))).status, 401)
  role = "view"
  assert.equal((await GET(new Request(url))).status, 200)
  assert.equal((await POST(new Request(url, { method: "POST" }))).status, 403)
  role = "edit"
  const foreign = new Request(url, {
    method: "POST",
    headers: { Origin: "https://other.local", Host: "test.local" },
  })
  assert.equal((await POST(foreign)).status, 403)
  const project = {
    ...blank(),
    title: "test",
    intel: "manual",
    channel: "video",
    script: "not a screenplay",
    final: true,
  }
  const bad = new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ job: "save", project }),
  })
  assert.equal((await POST(bad)).status, 400)
})
test("multipart novel to editable document text", async () => {
  role = "edit"
  const form = new FormData()
  const input = "她回到县城，发现了放在门口的箱子。".repeat(8)
  form.append("file", new File([new Uint8Array(await makeWord("行李", input, true))], "测试.docx"))
  const res = await POST(new Request(url, { method: "POST", body: form }))
  assert.equal(res.status, 200)
  assert.ok((await res.json()).text.includes(input))
})
test("personal Codex queue rejects unauthenticated, view-only and collaborator roles", async () => {
  mock("../src/lib/drama/queue", {
    queue: () => {
      throw Error("must not access queue")
    },
  })
  const { POST: submit } = require("../src/app/api/drama/local/route")
  for (const key of ["none", "view", "edit"]) {
    role = key
    const res = await submit(
      new Request(url + "/local", {
        method: "POST",
        headers: { Host: "test.local", Origin: "https://test.local", "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      }),
    )
    assert.equal(res.status, key === "none" ? 401 : 403)
  }
})
