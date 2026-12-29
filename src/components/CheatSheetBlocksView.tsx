import React from 'react';
import { Trash2 } from 'lucide-react';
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
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {blocks.map((block, blockIdx) => {
        const isCallout = block.kind === 'callout';

        return (
          <section
            key={block.id}
            className={`group/block ${
              isCallout
                ? 'pt-3 border-t border-dashed border-[#d9c4a3]'
                : blockIdx > 0
                  ? 'pt-3.5 border-t border-[#e9eeea]'
                  : ''
            }`}
          >
            {/* 1. Formula / Grammar Pattern — Borderless Soft Tile (#3) */}
            {block.kind === 'formula' && (
              <div
                className={`rounded-[10px] bg-[#f4f6f4] ${
                  compact ? 'px-3.5 py-3' : 'px-4 py-3.5'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3
                    className={`font-semibold text-[#576a60] truncate ${
                      compact ? 'text-[11.5px]' : 'text-[12.5px]'
                    }`}
                  >
                    {block.title}
                  </h3>
                  {editable && onDeleteBlock && (
                    <button
                      type="button"
                      title="Remove section"
                      onClick={() => onDeleteBlock(block.id)}
                      className="p-1 rounded text-[#83948b] hover:text-rose-600 hover:bg-white/70 opacity-70 sm:opacity-0 sm:group-hover/block:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
                  {block.items.map((item, idx) => {
                    const key = `${block.id}:f:${idx}`;
                    const masked = isMasked(key);
                    return (
                      <div
                        key={key}
                        onClick={() => {
                          if (quizMode && onToggleReveal) onToggleReveal(key);
                        }}
                        className={`${
                          idx > 0 ? 'pt-2.5 border-t border-[#e4eae5]' : ''
                        } ${quizMode ? 'cursor-pointer' : ''}`}
                      >
                        <div
                          className={`font-bold text-[#192821] leading-snug break-words ${
                            compact ? 'text-[13px]' : 'text-[14.5px]'
                          }`}
                        >
                          {item.expression}
                        </div>
                        <div
                          className={`mt-1 transition-[filter,opacity] duration-150 ${
                            masked
                              ? 'blur-[5px] opacity-35 select-none'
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
                              className={`mt-1 text-[#6c7e74] leading-snug ${
                                compact ? 'text-[11px]' : 'text-[12px]'
                              }`}
                            >
                              <span className="font-medium text-[#8a9b92] mr-1">
                                e.g.
                              </span>
                              <span>{item.example}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 2. Lookup Table — Editorial Handbook Hairline Rules (#1) */}
            {block.kind === 'table' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3
                    className={`font-semibold text-[#3b624f] truncate ${
                      compact ? 'text-[12px]' : 'text-[13px]'
                    }`}
                  >
                    {block.title}
                  </h3>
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

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#d4ddd7]">
                        {block.headers.map((h, hi) => (
                          <th
                            key={hi}
                            className={`font-semibold text-[#576a60] ${
                              compact
                                ? 'py-1.5 pr-2 text-[11px]'
                                : 'py-2 pr-3 text-[11.5px]'
                            }`}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#edf1ee]">
                      {block.rows.map((row, rIdx) => {
                        const key = `${block.id}:r:${rIdx}`;
                        const masked = isMasked(key);
                        return (
                          <tr
                            key={key}
                            onClick={() => {
                              if (quizMode && onToggleReveal) onToggleReveal(key);
                            }}
                            className={
                              quizMode
                                ? 'cursor-pointer hover:bg-[#f4f6f4]'
                                : ''
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className={`align-top break-words leading-snug ${
                                  compact
                                    ? 'py-1.5 pr-2 text-[11.5px]'
                                    : 'py-2 pr-3 text-[12.5px]'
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
              </div>
            )}

            {/* 3. Key Points List — Clean Editorial Bullets */}
            {block.kind === 'bullets' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3
                    className={`font-semibold text-[#3b624f] truncate ${
                      compact ? 'text-[12px]' : 'text-[13px]'
                    }`}
                  >
                    {block.title}
                  </h3>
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
                        <span className="w-1 h-1 rounded-full bg-[#3b624f] mt-[7px] shrink-0" />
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
              </div>
            )}

            {/* 4. Watch Out — Editorial Dashed Hairline Callout (#1) */}
            {block.kind === 'callout' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <h3
                    className={`font-semibold text-[#8c5616] truncate ${
                      compact ? 'text-[12px]' : 'text-[13px]'
                    }`}
                  >
                    {block.title}
                  </h3>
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

                <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
                  {block.items.map((text, idx) => {
                    const key = `${block.id}:c:${idx}`;
                    const masked = isMasked(key);
                    return (
                      <p
                        key={key}
                        onClick={() => {
                          if (quizMode && onToggleReveal) onToggleReveal(key);
                        }}
                        className={`leading-relaxed text-[#6b471b] ${
                          compact ? 'text-[11.5px]' : 'text-[12.5px]'
                        } ${quizMode ? 'cursor-pointer' : ''}`}
                      >
                        <span
                          className={
                            masked
                              ? 'blur-[5px] opacity-35 select-none transition-[filter,opacity] duration-150'
                              : 'transition-[filter,opacity] duration-150'
                          }
                        >
                          {text}
                        </span>
                      </p>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
