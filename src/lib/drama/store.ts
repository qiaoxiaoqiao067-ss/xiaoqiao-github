import { serviceClient } from "@/lib/supabase/service"
import { Project, projectSchema, summary } from "./model"

// This bucket is private and has no direct browser policies. A new revision
// is a create-only write, so two editors cannot silently overwrite each other.
const bucket = serviceClient.storage.from("drama-studio-v1")
const path = (space: string, id: string, version: number) =>
  space + "/" + id + "." + String(version).padStart(9, "0") + ".txt"
export async function readProject(space: string, id: string, version: number) {
  const { data, error } = await bucket.download(path(space, id, version))
  if (error) throw error
  return projectSchema.parse(JSON.parse(await data.text()))
}
export async function saveProject(space: string, input: Project) {
  const p = { ...input, updated: new Date().toISOString(), version: input.version + 1 }
  if (input.version) await readProject(space, input.id, input.version)
  const { error } = await bucket.upload(path(space, p.id, p.version), Buffer.from(JSON.stringify(p)), {
    contentType: "text/plain",
    upsert: false,
    cacheControl: "0",
  })
  if (error) {
    if (/duplicate|already exists|conflict/i.test(error.message)) return null
    throw error
  }
  return p
}
export async function listProjects(space: string) {
  const all = new Map<string, number>()
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await bucket.list(space, {
      limit: 500,
      offset,
      sortBy: { column: "name", order: "asc" },
    })
    if (error) throw error
    for (const row of data) {
      const m = row.name.match(/^([a-f0-9-]{36})\.(\d+)\.txt$/i)
      if (m) all.set(m[1], Math.max(Number(m[2]), all.get(m[1]) || 0))
    }
    if (data.length < 500) break
  }
  const ids = Array.from(all)
  const result = []
  for (let i = 0; i < ids.length; i += 8) {
    result.push(
      ...(await Promise.all(
        ids.slice(i, i + 8).map(async ([id, v]) => summary(await readProject(space, id, v))),
      )),
    )
  }
  return result.sort((x, y) => y.updated.localeCompare(x.updated))
}
