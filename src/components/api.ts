import type { Material, TaskDetail, TaskSummary, TemplateInfo, Workspace, WorkspaceSummary } from "@/lib/types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Galat ${res.status}`);
  return data as T;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  status: () => call<{ mode: "demo" | "live"; model: string | null }>("/api/status"),
  templates: () => call<TemplateInfo[]>("/api/templates"),
  workspaces: () => call<WorkspaceSummary[]>("/api/workspaces"),
  createWorkspace: (name: string, templateKey: string | null) =>
    call<Workspace>("/api/workspaces", { method: "POST", body: json({ name, templateKey }) }),
  workspace: (id: string) => call<Workspace>(`/api/workspaces/${id}`),
  updateWorkspace: (id: string, patch: Record<string, unknown>) =>
    call<Workspace>(`/api/workspaces/${id}`, { method: "PATCH", body: json(patch) }),
  addMaterial: (id: string, title: string, content: string) =>
    call<Material>(`/api/workspaces/${id}/materials`, { method: "POST", body: json({ title, content }) }),
  deleteMaterial: (id: string, materialId: string) =>
    call<{ ok: true }>(`/api/workspaces/${id}/materials/${materialId}`, { method: "DELETE" }),
  tasks: (id: string) => call<TaskSummary[]>(`/api/workspaces/${id}/tasks`),
  startTask: (id: string, message: string) =>
    call<{ taskId: string; runId: string }>(`/api/workspaces/${id}/tasks`, { method: "POST", body: json({ message }) }),
  task: (taskId: string) => call<TaskDetail>(`/api/tasks/${taskId}`),
  sendMessage: (taskId: string, message: string) =>
    call<{ runId: string }>(`/api/tasks/${taskId}/messages`, { method: "POST", body: json({ message }) }),
  runOfficeDemo: () =>
    call<{ workspaceId: string; taskId: string; reused: boolean; startEventId: number | null }>("/api/demo/kantor", { method: "POST", body: "{}" }),
  retry: (taskId: string, runId: string, fromPosition?: number) =>
    call<{ ok: true }>(`/api/tasks/${taskId}/retry`, { method: "POST", body: json({ runId, fromPosition }) }),
};
