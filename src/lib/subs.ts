import { api, demoStore, isDemo } from "./api";
import { localCache } from "./cache";

export type Cycle = "monthly" | "yearly" | "trial";
export type Sub = {
  id: number; name: string; category: string; price: number; cycle: Cycle;
  start_date: string; end_date: string | null; next_date: string | null; paid_count: number | null; share_count: number; share_role: "leader" | "member";
  rating: number; cancel_url: string; memo: string;
};
export type SubInput = Omit<Sub, "id">;

export const CATEGORIES = ["OTT", "음악", "AI·툴", "클라우드", "쇼핑", "게임", "뉴스·도서", "기타"];
export const CYCLE_LABEL: Record<Cycle, string> = { monthly: "월간", yearly: "연간", trial: "무료체험" };

export const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
export const dayKey = (d: Date) => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
};
export const today = () => dayKey(new Date());

const addDays = (iso: string, days: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + days));
};

const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(y, m - 1 + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(d, last));
  return dayKey(t);
};

const nextStep = (iso: string, cycle: Cycle) => (cycle === "yearly" ? addMonths(iso, 12) : addDays(iso, 30));

/**
 * 다음 결제일. 직접 적은 날짜가 있으면 그 날짜(지났으면 주기만큼 넘긴 날짜),
 * 없으면 시작일 기준 월간은 30일, 연간은 1년 단위로 오늘 이후 첫 날짜. 무료체험은 만료일(없으면 30일 뒤).
 */
export function nextBilling(s: Pick<Sub, "cycle" | "start_date" | "end_date" | "next_date">, base = today()): string | null {
  if (s.cycle === "trial") return s.next_date ?? s.end_date ?? addDays(s.start_date, 30);
  let d = s.next_date ? s.next_date : nextStep(s.start_date, s.cycle);
  for (let i = 0; i < 600 && d < base; i++) d = nextStep(d, s.cycle);
  if (s.end_date && d > s.end_date) return null;
  return d;
}

/** 지금까지 결제 횟수. 직접 적은 횟수가 있으면 그 값, 없으면 시작일부터 오늘까지 센다. 무료체험은 0. */
export function paidCycles(s: Pick<Sub, "cycle" | "start_date" | "end_date" | "paid_count">, base = today()): number {
  if (s.paid_count !== null && s.paid_count !== undefined) return s.paid_count;
  if (s.cycle === "trial") return 0;
  const until = s.end_date && s.end_date < base ? s.end_date : base;
  let d = s.start_date, n = 0;
  while (d <= until && n < 600) { n++; d = nextStep(d, s.cycle); }
  return n;
}
/** 지금까지 내가 낸 누적 금액(실부담 기준). */
export const paidSoFar = (s: Pick<Sub, "cycle" | "start_date" | "end_date" | "paid_count" | "price" | "share_count">, base = today()) =>
  paidCycles(s, base) * (s.price / Math.max(1, s.share_count));

export const daysUntil = (iso: string, base = today()) =>
  Math.round((Date.parse(iso) - Date.parse(base)) / 864e5);

/** 월 환산 정가: 연간은 12로 나눈다. 무료체험은 체험 뒤 매달 낼 금액 그대로. */
export const monthlyPrice = (s: Pick<Sub, "price" | "cycle">) => (s.cycle === "yearly" ? s.price / 12 : s.price);
export const myShare = (s: Pick<Sub, "price" | "cycle" | "share_count">) => monthlyPrice(s) / Math.max(1, s.share_count);
export const dDay = (n: number) => (n === 0 ? "D-Day" : n > 0 ? `D-${n}` : `D+${-n}`);

// ---- 저장 ----------------------------------------------------------------------------

/** 로그인 없이 내 목록을 구분하는 브라우저별 id. 회사용으로 열면 서버가 구성원 id 를 우선한다. */
function userId() {
  try {
    let id = localStorage.getItem("sub.user");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("sub.user", id); }
    return id;
  } catch { return "local"; }
}
const headers = () => ({ "x-sub-user": userId() });

let demoSeq = 0;
let inflightList: Promise<Sub[]> | null = null;
const demoKey = "subs";
export const subsApi = {
  list(): Promise<Sub[]> {
    if (inflightList) return inflightList;
    inflightList = (async () => {
      try {
        const rows = (await api<{ rows: Sub[] }>("/api/subscriptions", { headers: headers() })).rows;
        if (rows.length > 0) {
          await localCache.save(rows);
          return rows;
        }
        const cached = await localCache.load();
        if (cached && cached.rows.length > 0) {
          const restored: Sub[] = [];
          for (const { id: _id, ...v } of cached.rows) {
            try { restored.push(await subsApi.create(v)); } catch { /* ignore individual restore error */ }
          }
          if (restored.length > 0) {
            await localCache.save(restored);
            return restored;
          }
          return cached.rows;
        }
        return rows;
      } catch (e) {
        const cached = await localCache.load();
        if (cached) return cached.rows;
        if (isDemo(e)) return demoStore.get<Sub[]>(demoKey, []);
        throw e;
      }
    })().finally(() => { inflightList = null; });
    return inflightList;
  },
  async create(v: SubInput): Promise<Sub> {
    try { return (await api<{ row: Sub }>("/api/subscriptions", { method: "POST", headers: headers(), body: JSON.stringify(v) })).row; }
    catch (e) {
      if (!isDemo(e)) throw e;
      const rows = demoStore.get<Sub[]>(demoKey, []);
      const row = { ...v, id: Date.now() * 1000 + (++demoSeq % 1000) };
      demoStore.set(demoKey, [row, ...rows]);
      return row;
    }
  },
  async update(id: number, v: Partial<SubInput>): Promise<Sub> {
    try { return (await api<{ row: Sub }>(`/api/subscriptions/${id}`, { method: "PUT", headers: headers(), body: JSON.stringify(v) })).row; }
    catch (e) {
      if (!isDemo(e)) throw e;
      const rows = demoStore.get<Sub[]>(demoKey, []).map(r => (r.id === id ? { ...r, ...v } : r));
      demoStore.set(demoKey, rows);
      return rows.find(r => r.id === id)!;
    }
  },
  async remove(id: number) {
    try { await api(`/api/subscriptions/${id}`, { method: "DELETE", headers: headers() }); }
    catch (e) {
      if (!isDemo(e)) throw e;
      demoStore.set(demoKey, demoStore.get<Sub[]>(demoKey, []).filter(r => r.id !== id));
    }
  },
};
