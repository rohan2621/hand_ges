import React from 'react';
import { Cpu, Layers, ShieldCheck } from 'lucide-react';
import type { SystemStatus } from '../types';

interface AboutViewProps {
  status: SystemStatus | null;
}

export const AboutView: React.FC<AboutViewProps> = ({ status }) => {
  return (
    <div className="space-y-5 max-w-4xl">
      <header className="bg-white border border-slate-200 rounded-md p-5 shadow-sm">
        <div className="text-[11px] font-mono uppercase tracking-wider text-sky-600 font-semibold">
          Architecture &amp; Attribution
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900 mt-0.5">
          About ASL Bridge
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Offline-first American Sign Language recognition and two-way communication workspace.
        </p>
      </header>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
          <Layers className="w-4 h-4 text-sky-600" />
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
            Local Inference Pipeline
          </h3>
        </div>
        <div className="p-4">
          <div className="rounded-md bg-slate-50 border border-slate-200 p-4 font-mono text-xs text-slate-700 leading-relaxed overflow-x-auto">
            WEBCAM → FRAME CAPTURE → MEDIAPIPE TASKS (HAND + POSE + FACE) → ASPECT &amp; HANDEDNESS NORMALIZATION
            → ONNX RUNTIME (STATIC + DYNAMIC) → EMA SMOOTHING &amp; CONFIDENCE GATE
            → TEXT COMPOSITION / LOCAL SPEECHSYNTHESIS
          </div>
        </div>
      </section>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
          <Cpu className="w-4 h-4 text-emerald-600" />
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
            Pretrained &amp; Exported Checkpoints
          </h3>
        </div>
        <div className="divide-y divide-slate-200">
          {(status?.models || []).map((m) => (
            <div key={m.id} className="p-4 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{m.name}</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-sm bg-slate-100 border border-slate-200 text-sky-700">
                  {m.license}
                </span>
              </div>
              <p className="text-xs text-slate-600">{m.notes}</p>
              <p className="text-[11px] font-mono text-slate-500">Source: {m.repository}</p>
            </div>
          ))}
          {(status?.mediapipe_files || []).map((mp) => (
            <div key={mp.name} className="p-4 flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-slate-900">{mp.name}</div>
                <div className="text-xs text-slate-500 font-mono">
                  {mp.source} • {mp.file}
                </div>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-sm bg-slate-100 border border-slate-200 text-emerald-700">
                {mp.license}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sky-600" />
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
            Honest Scope &amp; Limitations
          </h3>
        </div>
        <ul className="p-4 list-disc list-inside text-sm text-slate-700 space-y-1.5">
          <li>Static recognition uses 21 normalized MediaPipe hand landmarks (96.74% Hnam25 P9 test, 96.57% Marxulia held-out test).</li>
          <li>Dynamic word recognition supports 25 common ASL words and requires clear two-hand visibility across a 30-frame window.</li>
          <li>Text-to-ASL performs verified word-level gloss lookup ({status?.dictionary_count ?? 40} WLASL signs) plus manual alphabet fingerspelling — not full ASL grammatical translation.</li>
        </ul>
      </section>
    </div>
  );
};
