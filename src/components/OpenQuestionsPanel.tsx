'use client';

import { Icon } from './Icon';

interface Props {
  questions: string[];
}

export function OpenQuestionsPanel({ questions }: Props) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
        Open questions
      </h3>
      {questions.length === 0 ? (
        <p className="text-sm text-zinc-500">No gaps flagged.</p>
      ) : (
        <ul className="space-y-1.5">
          {questions.map((q, i) => (
            <li key={i} className="flex gap-2 text-sm text-zinc-600">
              <Icon
                name="help"
                size={14}
                className="mt-0.5 shrink-0 text-amber-500"
              />
              <span>{q}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
