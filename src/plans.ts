// Training-plan progress, kept on the server (so it works on any computer) with a local copy.
import { api } from './api';

const local = (plan: string): string[] => { try { return JSON.parse(localStorage.getItem(`plan.${plan}`) ?? '[]'); } catch { return []; } };
const keep = (plan: string, ids: string[]) => localStorage.setItem(`plan.${plan}`, JSON.stringify(ids));

export function planDoneLocal(plan: string) { return local(plan); }

/** Progress from the server, merged with anything only done locally (which is then sent up). */
export async function planDone(plan: string): Promise<string[]> {
  const mine = local(plan);
  try {
    const { plans } = await api<{ plans: Record<string, string[]> }>('/api/plans');
    const server = plans[plan] ?? [];
    for (const id of mine.filter((x) => !server.includes(x))) void api('/api/plans', { method: 'POST', body: { plan, id } }).catch(() => {});
    const all = [...new Set([...server, ...mine])];
    keep(plan, all);
    return all;
  } catch { return mine; }
}

export async function markDone(plan: string, id: string): Promise<string[]> {
  const all = [...new Set([...local(plan), id])];
  keep(plan, all);
  try { await api('/api/plans', { method: 'POST', body: { plan, id } }); } catch { /* sent next time planDone runs */ }
  return all;
}

export async function resetPlan(plan: string) {
  keep(plan, []);
  try { await api('/api/plans', { method: 'POST', body: { plan, reset: true } }); } catch { /* offline */ }
}
