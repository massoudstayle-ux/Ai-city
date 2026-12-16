import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className="flex h-11 items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/90 px-3.5 text-xs font-extrabold text-slate-950 shadow-lg hover:bg-emerald-400 active:scale-95 transition-transform whitespace-nowrap"
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>تثبيت كتطبيق على الهاتف</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/20 bg-[#0d1424]/88 px-3.5 text-xs font-bold text-slate-100 shadow-lg hover:bg-[#172033] active:scale-95 transition-transform whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>تثبيت على iOS</span>
        </button>

        {showIOSGuide && (
          <div
            dir="rtl"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          >
            <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0d1424] p-6 text-right shadow-2xl">
              <h3 className="text-lg font-extrabold text-white">تثبيت اللعبة على iPhone / iPad</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط سفاري.
                <br />
                2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl bg-amber-500 py-2.5 text-sm font-extrabold text-slate-950"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
