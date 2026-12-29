import React from 'react';
import { AlertTriangle, BookOpen, Calculator, Table2, Trash2 } from 'lucide-react';
import type { CheatSheetBlock } from '../types/board';

interface CheatSheetBlocksViewProps {
  blocks: CheatSheetBlock[];
  compact?: boolean;
  quizMode?: boolean;
  revealedKeys?: Set<string>;
  onToggleReveal?: (key: string) => void;
  editable?: boolean;
  onDeleteBlock?: (blockId: string) => void;
}

const BLOCK_ICON: Record<CheatSheetBlock['kind'], React.ReactNode> = {
  formula: <Calculator className="w-3.5 h-3.5 text-[#3b624f]" />,
  table: <Table2 className="w-3.5 h-3.5 text-[#3b624f]" />,
  bullets: <BookOpen className="w-3.5 h-3.5 text-[#3b624f]" />,
  callout: <AlertTriangle className="w-3.5 h-3.5 text-[#b4691e]" />,
};

export const CheatSheetBlocksView: React.FC<CheatSheetBlocksViewProps> = ({
  blocks,
  compact = false,
  quizMode = false,
  revealedKeys,
  onToggleReveal,
  editable = false,
  onDeleteBlock,
}) => {
  const isMasked = (key: string) => quizMode && !revealedKeys?.has(key);

  return (
    <div className={compact ? 'space-y-3.5' : 'space-y-5'}>
      {blocks.map((block) => (
        <section key={block.id} className="group/block">
          {/* Section heading */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {BLOCK_ICON[block.kind]}
              <h3
                className={`font-semibold text-[#192821] truncate ${
                  compact ? 'text-[12.5px]' : 'text-[13.5px]'
                }`}
              >
                {block.title}
              </h3>
            </div>
            {editable && onDeleteBlock && (
              <button
                type="button"
                title="Remove section"
                onClick={() => onDeleteBlock(block.id)}
                className="p-1 rounded text-[#83948b] hover:text-rose-600 hover:bg-rose-50 opacity-70 sm:opacity-0 sm:group-hover/block:opacity-100 transition-opacity cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 1. Formula / Grammar Pattern Plate */}
          {block.kind === 'formula' && (
            <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
              {block.items.map((item, idx) => {
                const key = `${block.id}:f:${idx}`;
                const masked = isMasked(key);
                return (
                  <div
                    key={key}
                    onClick={() => {
                      if (quizMode && onToggleReveal) onToggleReveal(key);
                    }}
                    className={`rounded-[6px] border border-[#dce6df] border-l-[3px] border-l-[#3b624f] bg-[#f5f9f6] ${
                      compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'
                    } ${quizMode ? 'cursor-pointer hover:border-[#3b624f]/70 transition-colors' : ''}`}
                  >
                    <div
                      className={`font-semibold text-[#192821] leading-snug break-words ${
                        compact ? 'text-[12.5px]' : 'text-[14px]'
                      }`}
                    >
                      {item.expression}
                    </div>
                    <div
                      className={`mt-1 transition-[filter,opacity] duration-150 ${
                        masked
                          ? 'blur-[5px] opacity-40 select-none'
                          : 'blur-0 opacity-100'
                      }`}
                    >
                      <p
                        className={`text-[#3f5248] leading-snug ${
                          compact ? 'text-[11.5px]' : 'text-[12.5px]'
                        }`}
                      >
                        {item.meaning}
                      </p>
                      {item.example && (
                        <p
                          className={`mt-1 pl-2 border-l border-[#c4dccd] text-[#576a60] italic leading-snug ${
                            compact ? 'text-[11px]' : 'text-[12px]'
                          }`}
                        >
                          {item.example}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 2. Compact Lookup Table (Vocab / V1-V2-V3 / Symbols) */}
          {block.kind === 'table' && (
            <div className="rounded-[6px] border border-[#d8e0da] overflow-hidden bg-white">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-[#f3f4f0] border-b border-[#d8e0da]">
                    {block.headers.map((h, hi) => (
                      <th
                        key={hi}
                        className={`font-semibold text-[#3f5248] ${
                          compact
                            ? 'px-2 py-1.5 text-[11px]'
                            : 'px-3 py-2 text-[11.5px]'
                        }`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e7ece8]">
                  {block.rows.map((row, rIdx) => {
                    const key = `${block.id}:r:${rIdx}`;
                    const masked = isMasked(key);
                    return (
                      <tr
                        key={key}
                        onClick={() => {
                          if (quizMode && onToggleReveal) onToggleReveal(key);
                        }}
                        className={`${
                          rIdx % 2 === 1 ? 'bg-[#fbfbf9]' : 'bg-white'
                        } ${quizMode ? 'cursor-pointer hover:bg-[#ebf3ee]/50' : ''}`}
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`align-top break-words leading-snug ${
                              compact
                                ? 'px-2 py-1.5 text-[11.5px]'
                                : 'px-3 py-2 text-[12.5px]'
                            } ${
                              cIdx === 0
                                ? 'font-semibold text-[#192821]'
                                : 'text-[#3f5248]'
                            }`}
                          >
                            <span
                              className={
                                cIdx > 0 && masked
                                  ? 'blur-[5px] opacity-35 select-none inline-block transition-[filter,opacity] duration-150'
                                  : 'inline-block transition-[filter,opacity] duration-150'
                              }
                            >
                              {cell}
                            </span>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* 3. Key Points List */}
          {block.kind === 'bullets' && (
            <ul className={compact ? 'space-y-1.5' : 'space-y-2'}>
              {block.items.map((text, idx) => {
                const key = `${block.id}:b:${idx}`;
                const masked = isMasked(key);
                return (
                  <li
                    key={key}
                    onClick={() => {
                      if (quizMode && onToggleReveal) onToggleReveal(key);
                    }}
                    className={`flex items-start gap-2 leading-snug text-[#2d4036] ${
                      compact ? 'text-[12px]' : 'text-[13px]'
                    } ${quizMode ? 'cursor-pointer' : ''}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3b624f] mt-[6px] shrink-0" />
                    <span
                      className={
                        masked
                          ? 'blur-[5px] opacity-35 select-none transition-[filter,opacity] duration-150'
                          : 'transition-[filter,opacity] duration-150'
                      }
                    >
                      {text}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {/* 4. Watch Out / Common Mistakes Callout */}
          {block.kind === 'callout' && (
            <div
              className={`rounded-[6px] border border-[#ebd7ba] border-l-[3px] border-l-[#c2853e] bg-[#fdf7ec] ${
                compact ? 'px-2.5 py-2 space-y-1.5' : 'px-3.5 py-2.5 space-y-2'
              }`}
            >
              {block.items.map((text, idx) => {
                const key = `${block.id}:c:${idx}`;
                const masked = isMasked(key);
                return (
                  <div
                    key={key}
                    onClick={() => {
                      if (quizMode && onToggleReveal) onToggleReveal(key);
                    }}
                    className={`flex items-start gap-2 leading-snug text-[#5a3b14] ${
                      compact ? 'text-[11.5px]' : 'text-[12.5px]'
                    } ${quizMode ? 'cursor-pointer' : ''}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#c2853e] mt-[6px] shrink-0" />
                    <span
                      className={
                        masked
                          ? 'blur-[5px] opacity-35 select-none transition-[filter,opacity] duration-150'
                          : 'transition-[filter,opacity] duration-150'
                      }
                    >
                      {text}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ))}
    </div>
  );
};
