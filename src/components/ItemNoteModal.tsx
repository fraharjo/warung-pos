"use client";

import { useEffect, useState } from "react";
import { X, SlidersHorizontal } from "lucide-react";

interface ItemNoteModalProps {
  open: boolean;
  menuName: string;
  initialChips: string[];
  initialCustomNote: string;
  quickNotes: string[];
  savingQuickNotes: boolean;
  onPersistQuickNotes: (next: string[]) => Promise<void>;
  onResetQuickNotes: () => Promise<void>;
  onClose: () => void;
  onSave: (chips: string[], customNote: string) => void;
}

export function ItemNoteModal({
  open,
  menuName,
  initialChips,
  initialCustomNote,
  quickNotes,
  savingQuickNotes,
  onPersistQuickNotes,
  onResetQuickNotes,
  onClose,
  onSave,
}: ItemNoteModalProps) {
  const [selectedChips, setSelectedChips] = useState<string[]>(initialChips);
  const [customNote, setCustomNote] = useState(initialCustomNote);
  const [editingQuickNotes, setEditingQuickNotes] = useState(false);
  const [newQuickNote, setNewQuickNote] = useState("");

  useEffect(() => {
    if (open) {
      setSelectedChips(initialChips);
      setCustomNote(initialCustomNote);
      setEditingQuickNotes(false);
      setNewQuickNote("");
    }
  }, [open, initialChips, initialCustomNote]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function toggleChip(chip: string) {
    setSelectedChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
    );
  }

  async function handleAddQuickNote() {
    const trimmed = newQuickNote.trim();
    if (!trimmed || trimmed.length > 30 || quickNotes.length >= 12) return;
    if (quickNotes.some((n) => n.toLowerCase() === trimmed.toLowerCase())) return;
    setNewQuickNote("");
    await onPersistQuickNotes([...quickNotes, trimmed]);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-note-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="item-note-modal-title"
              className="text-base font-bold text-slate-900"
            >
              Catatan item
            </h2>
            <p className="text-sm text-slate-600 truncate mt-0.5">{menuName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal catatan item"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Pilihan Cepat
              </span>
              <button
                type="button"
                onClick={() => setEditingQuickNotes((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{editingQuickNotes ? "Selesai" : "Atur"}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {quickNotes.map((chip) => {
                const active = selectedChips.includes(chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleChip(chip)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-sm font-semibold border transition cursor-pointer ${
                      active
                        ? "bg-blue-50 border-blue-700 text-blue-700"
                        : "bg-white border-slate-300 text-slate-800 hover:border-slate-500"
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>

            {editingQuickNotes && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Kelola Pilihan Cepat ({quickNotes.length}/12)
                  </span>
                  <button
                    type="button"
                    disabled={savingQuickNotes}
                    onClick={onResetQuickNotes}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>
                {quickNotes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {quickNotes.map((chip) => (
                      <span
                        key={chip}
                        className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                      >
                        <span>{chip}</span>
                        <button
                          type="button"
                          disabled={savingQuickNotes}
                          onClick={async () => {
                            const next = quickNotes.filter((c) => c !== chip);
                            setSelectedChips((prev) =>
                              prev.filter((c) => c !== chip)
                            );
                            await onPersistQuickNotes(next);
                          }}
                          aria-label={`Hapus pilihan cepat ${chip}`}
                          className="p-0.5 rounded-full hover:bg-red-100 hover:text-red-700 text-slate-500 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={30}
                    value={newQuickNote}
                    onChange={(e) => setNewQuickNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddQuickNote();
                      }
                    }}
                    placeholder="Tambah pilihan cepat..."
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={
                      savingQuickNotes ||
                      !newQuickNote.trim() ||
                      quickNotes.length >= 12
                    }
                    onClick={handleAddQuickNote}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Tambah
                  </button>
                </div>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="item-custom-note"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2"
            >
              Catatan Lain
            </label>
            <input
              id="item-custom-note"
              type="text"
              maxLength={100}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onSave(selectedChips, customNote.trim());
                }
              }}
              placeholder="Contoh: Dada jangan gosong, kuah dipisah..."
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
            />
            <p className="text-xs text-slate-500 mt-2">
              Catatan ini tercetak di struk tepat di bawah nama item.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-sm font-semibold text-slate-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => onSave(selectedChips, customNote.trim())}
            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white text-sm font-bold cursor-pointer"
          >
            Simpan catatan
          </button>
        </div>
      </div>
    </div>
  );
}
