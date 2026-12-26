import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  ApiError,
  deleteReceipt,
  fetchReceipts,
  scanReceipt,
  type ReceiptItem,
  type SpendCategory,
} from "../lib/api";

interface ReceiptsCardProps {
  token: string | null;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message;
  }
  return "Something went wrong";
}

function formatCategory(cat: string): string {
  return cat.replace(/_/g, " ");
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function ReceiptsCard({ token }: ReceiptsCardProps) {
  const [receipts, setReceipts] = useState<ReceiptItem[]>([]);
  const [last7DaysTotal, setLast7DaysTotal] = useState(0);
  const [last7DaysCount, setLast7DaysCount] = useState(0);
  const [byCategory, setByCategory] = useState<
    Partial<Record<SpendCategory, number>>
  >({});
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [scanning, setScanning] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [lastPreview, setLastPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function refreshReceipts(activeToken: string) {
    const res = await fetchReceipts(activeToken);
    setReceipts(res.receipts);
    setLast7DaysTotal(res.last7DaysTotal);
    setLast7DaysCount(res.last7DaysCount);
    setByCategory(res.byCategory);
  }

  useEffect(() => {
    if (!token) {
      setReceipts([]);
      setLast7DaysTotal(0);
      setLast7DaysCount(0);
      setByCategory({});
      setSelectedFile(null);
      setLastPreview(null);
      setError(null);
      return;
    }

    let cancelled = false;
    fetchReceipts(token)
      .then((res) => {
        if (cancelled) return;
        setReceipts(res.receipts);
        setLast7DaysTotal(res.last7DaysTotal);
        setLast7DaysCount(res.last7DaysCount);
        setByCategory(res.byCategory);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(getErrorMessage(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setError(null);
    setLastPreview(null);
  }

  async function handleScan() {
    if (!token || !selectedFile || scanning) return;

    setScanning(true);
    setError(null);
    setLastPreview(null);
    try {
      const res = await scanReceipt(token, selectedFile);
      setLastPreview(
        `Saved ${res.receipt.merchant} (₹${res.receipt.amount}) — ${res.extractedTextPreview}`
      );
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await refreshReceipts(token);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setScanning(false);
    }
  }

  async function handleDelete(id: string) {
    if (!token || deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      await deleteReceipt(token, id);
      await refreshReceipts(token);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  const categoryEntries = Object.entries(byCategory).filter(
    (entry): entry is [string, number] =>
      typeof entry[1] === "number" && entry[1] > 0
  );

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Bills & UPI Receipt Scanner (Sarvam Document AI)
          </h2>
          <p className="text-xs text-slate-400">
            Future You automatically factors your last 7 days of scanned receipts
            into your live calls.
          </p>
        </div>
        <span className="rounded-full bg-amber-500/15 px-3 py-1 font-mono text-xs text-amber-300">
          7d Spend: ₹{last7DaysTotal.toLocaleString("en-IN")} ({last7DaysCount})
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </div>
      )}

      {lastPreview && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {lastPreview}
        </div>
      )}

      {!token ? (
        <p className="text-sm text-slate-400">
          Sign in on Card 1 (or try the Guest Demo) to scan UPI screenshots and
          bills.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              disabled={scanning}
              onChange={handleFileChange}
              className="block max-w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:font-medium file:text-slate-100 hover:file:bg-slate-700 disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!selectedFile || scanning}
              onClick={handleScan}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {scanning
                ? "Scanning with Document AI..."
                : "Scan Receipt / UPI Screenshot"}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Supports PNG, JPEG, and PDF (up to 6 MB, processed in memory).
          </p>

          {categoryEntries.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {categoryEntries.map(([cat, amount]) => (
                <span
                  key={cat}
                  className="rounded-full border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-200"
                >
                  <span className="capitalize">{formatCategory(cat)}</span>:{" "}
                  <span className="font-mono text-amber-300">₹{amount}</span>
                </span>
              ))}
            </div>
          )}

          {receipts.length === 0 ? (
            <p className="rounded-xl bg-slate-950/70 p-4 text-xs text-slate-500">
              No scanned receipts yet. Upload a bill or UPI payment screenshot
              above.
            </p>
          ) : (
            <div className="space-y-2 rounded-xl bg-slate-950/70 p-3">
              {receipts.map((receipt) => (
                <div
                  key={receipt.id}
                  className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-2 text-xs last:border-b-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-100">
                      {receipt.merchant}{" "}
                      <span className="font-mono text-amber-300">
                        ₹{receipt.amount}
                      </span>
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {formatCategory(receipt.category)}
                      {receipt.spendDate ? ` · ${formatDate(receipt.spendDate)}` : ""}
                      {receipt.rawSummary ? ` · ${receipt.rawSummary}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={deletingId === receipt.id}
                    onClick={() => handleDelete(receipt.id)}
                    className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-rose-300 disabled:opacity-50"
                  >
                    {deletingId === receipt.id ? "..." : "Delete"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

