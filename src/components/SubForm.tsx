import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { CATEGORIES, CYCLE_LABEL, type Cycle, type Sub, type SubInput, paidCycles, today, won } from "../lib/subs";
import { Stars } from "./Stars";

const blank = (): SubInput => ({
  name: "", category: "OTT", price: 0, cycle: "monthly", start_date: today(), end_date: null, next_date: null, paid_count: null,
  share_count: 1, share_role: "member", rating: 3, cancel_url: "", memo: "",
});

const field = "h-control w-full rounded-control border border-line bg-field px-3 text-step-0 outline-none focus-visible:border-line-strong focus-visible:ring-2 focus-visible:ring-ring/30";
const label = "mb-1.5 block text-step--1 text-ink-2";

export function SubForm({ initial, onClose, onSave, onDelete }: {
  initial: Sub | null;
  onClose: () => void;
  onSave: (v: SubInput) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [v, setV] = useState<SubInput>(() => (initial ? { ...initial } : blank()));
  const [shared, setShared] = useState((initial?.share_count ?? 1) > 1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof SubInput>(k: K, val: SubInput[K]) => setV(p => ({ ...p, [k]: val }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const count = shared ? Math.max(2, v.share_count) : 1;
  const perCycle = v.price / count;
  const monthlyPrice = v.cycle === "yearly" ? v.price / 12 : v.price;
  const monthlyMine = monthlyPrice / count;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!v.name.trim()) return setErr("플랫폼 이름을 적어 주세요");
    if (!(v.price > 0)) return setErr("결제 요금을 적어 주세요");
    if (!v.start_date) return setErr("시작일을 골라 주세요");
    setBusy(true);
    try { await onSave({ ...v, share_count: count, end_date: v.end_date || null, next_date: v.next_date || null }); }
    catch (ex) { setErr(ex instanceof Error ? ex.message : "저장하지 못했어요"); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 pt-[6vh]" onClick={onClose} role="presentation">
      <form onSubmit={submit} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="subform-title"
        className="w-full max-w-xl rounded-card bg-surface p-6 shadow-3">
        <div className="mb-5 flex items-center justify-between">
          <h2 id="subform-title" className="text-step-2 font-semibold tracking-heading">{initial ? "구독 수정" : "새 구독 추가"}</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="grid h-9 w-9 place-items-center rounded-control text-ink-3 hover:bg-ground-2"><X size={18} /></button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="f-name">플랫폼명 *</label>
            <input id="f-name" className={field} value={v.name} onChange={e => set("name", e.target.value)} placeholder="예시: 넷플릭스" autoFocus />
          </div>
          <div>
            <label className={label} htmlFor="f-cat">카테고리</label>
            <select id="f-cat" className={field} value={v.category} onChange={e => set("category", e.target.value)}>
              {CATEGORIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="f-price">총 결제 요금 (원) *</label>
            <input id="f-price" type="number" inputMode="numeric" min={0} className={`${field} tabular-nums`} value={v.price || ""} onChange={e => set("price", Math.max(0, Math.round(Number(e.target.value) || 0)))} placeholder="17000" />
          </div>
          <div>
            <label className={label} htmlFor="f-cycle">결제 주기</label>
            <select id="f-cycle" className={field} value={v.cycle} onChange={e => set("cycle", e.target.value as Cycle)}>
              {(Object.keys(CYCLE_LABEL) as Cycle[]).map(c => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="f-start">시작일 *</label>
            <input id="f-start" type="date" className={field} value={v.start_date} onChange={e => set("start_date", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="f-next">다음 결제일 (비우면 자동 계산)</label>
            <input id="f-next" type="date" className={field} value={v.next_date ?? ""} onChange={e => set("next_date", e.target.value || null)} />
          </div>
          <div>
            <label className={label} htmlFor="f-end">{v.cycle === "trial" ? "무료체험 만료일" : "만료일 (없으면 비워 두기)"}</label>
            <input id="f-end" type="date" className={field} value={v.end_date ?? ""} onChange={e => set("end_date", e.target.value || null)} />
          </div>

          <div className="sm:col-span-2">
            <label className={label} htmlFor="f-paid">지금까지 결제 횟수 (비우면 시작일로 자동 계산)</label>
            <div className="flex items-center gap-3">
              <input id="f-paid" type="number" inputMode="numeric" min={0} max={10000} className={`${field} max-w-40 tabular-nums`} value={v.paid_count ?? ""}
                onChange={e => set("paid_count", e.target.value === "" ? null : Number(e.target.value))} placeholder={String(paidCycles({ ...v, paid_count: null }))} />
              <span className="text-step--1 text-ink-2">회 → 누적 <b className="text-ink tabular-nums">{won(paidCycles(v) * perCycle)}</b></span>
            </div>
          </div>

          <fieldset className="rounded-card border border-line p-4 sm:col-span-2">
            <label className="flex cursor-pointer items-center gap-2 font-medium">
              <input type="checkbox" className="h-4 w-4 accent-[#1b5e46]" checked={shared} onChange={e => { setShared(e.target.checked); if (e.target.checked && v.share_count < 2) set("share_count", 2); }} />
              N빵 공유 중
            </label>
            {shared && (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={label} htmlFor="f-count">총 참여 인원 (본인 포함)</label>
                  <input id="f-count" type="number" min={2} max={50} className={`${field} tabular-nums`} value={v.share_count} onChange={e => set("share_count", Number(e.target.value))} />
                </div>
                <div>
                  <span className={label}>내 역할</span>
                  <div className="flex h-control overflow-hidden rounded-control border border-line text-step--1">
                    {(["member", "leader"] as const).map(r => (
                      <button type="button" key={r} onClick={() => set("share_role", r)}
                        className={`flex-1 ${v.share_role === r ? "bg-ink text-on-accent" : "text-ink-2 hover:bg-ground-2"}`}>
                        {r === "member" ? "파티원 (송금)" : "파티장 (결제)"}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-step--1 text-ink-2 sm:col-span-2">
                  내 월 지출금 <b className="text-ink tabular-nums">{won(monthlyMine)}</b>
                  {v.share_role === "leader" && <> · 월 받을 돈 <b className="text-[#1b5e46] tabular-nums">{won(monthlyPrice - monthlyMine)}</b></>}
                </p>
              </div>
            )}
          </fieldset>

          <div>
            <span className={label}>선호도 별점</span>
            <Stars value={v.rating} onChange={r => set("rating", r)} size={26} />
          </div>
          <div>
            <label className={label} htmlFor="f-url">해지 페이지 링크</label>
            <input id="f-url" type="url" className={field} value={v.cancel_url} onChange={e => set("cancel_url", e.target.value)} placeholder="https://…" />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="f-memo">메모</label>
            <input id="f-memo" className={field} value={v.memo} onChange={e => set("memo", e.target.value)} placeholder="예시: 가족 계정, 결제 카드 신한" />
          </div>
        </div>

        {err && <p role="alert" className="mt-4 text-step--1 text-danger">{err}</p>}

        <div className="mt-6 flex items-center justify-between gap-3">
          {onDelete ? (
            <button type="button" disabled={busy} onClick={async () => { if (confirm("이 구독을 목록에서 지울까요?")) { setBusy(true); await onDelete(); } }}
              className="h-control rounded-control px-3 text-step--1 text-danger hover:bg-danger/10">목록에서 삭제</button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="h-control rounded-control border border-line px-4 hover:bg-ground-2">취소</button>
            <button type="submit" disabled={busy} className="h-control rounded-control bg-[#1b5e46] px-5 font-medium text-white disabled:opacity-60">
              {busy ? "저장 중…" : "저장"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
