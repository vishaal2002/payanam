import { SnowflakeIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import type { Journey } from '../../domain/journey';
import { PASS_BY_ID } from '../../domain/passes';
import type { Evaluation, Plan } from '../../domain/window';
import { clockParts, type UnitSystem } from '../../lib/format';
import { SPRING } from '../../lib/motion';

/**
 * A shut pass the chosen route was sent around, or that was dropped because another route stays open.
 */
export function ClosureNote({ journey }: Readonly<{ journey: Journey }>) {
  const notes = journey.closures;
  if (!notes?.length) return null;
  const text = notes
    .map((n) => {
      const name = PASS_BY_ID[n.passId]?.name ?? 'That pass';
      return n.viaName
        ? `${name} is shut for the season, so this route uses the ${n.viaName}.`
        : `${name} is shut for the season, so that way isn't offered.`;
    })
    .join(' ');
  return <p className="rounded-[16px] bg-sunken/70 px-3.5 py-3 text-[13px] leading-relaxed text-ink-2 [text-wrap:pretty]">{text}</p>;
}

/**
 * A seasonal pass on the selected route that's shut, or may be, when you'd reach it. Routing
 * engines don't know about snow closures, so this says plainly why the stretch is marked No-go.
 */
export function PassAlert({ plan, evaluation, units }: Readonly<{ plan: Plan; evaluation: Evaluation; units: UnitSystem }>) {
  const reduce = useReducedMotion();
  const hit = evaluation.readings.find((r) => r.checkpoint.passId && (r.assessment?.levels.closure ?? 0) > 0);
  if (!hit) return null;
  const pass = PASS_BY_ID[hit.checkpoint.passId!]!;
  const shut = hit.assessment!.levels.closure === 4;
  const at = clockParts(hit.etaMs, plan.createdMs);
  const month = new Intl.DateTimeFormat(undefined, { month: 'long' }).format(hit.etaMs);
  const height = units === 'imperial' ? `${Math.round(pass.elevationM * 3.28084).toLocaleString()} ft` : `${pass.elevationM.toLocaleString()} m`;
  const color = shut ? 'var(--risk-4)' : 'var(--risk-3)';

  return (
    <motion.section
      role="alert"
      initial={reduce ? false : { opacity: 0, y: -8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={SPRING.settle}
      className="relative overflow-hidden rounded-[22px] p-4 pl-[3.25rem]"
      style={{ background: `color-mix(in srgb, ${color} 9%, var(--raised))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 30%, transparent)` }}
    >
      <span className="absolute left-4 top-4 grid size-7 place-items-center rounded-full text-white" style={{ background: color }}>
        <SnowflakeIcon size={15} weight="bold" />
      </span>
      <p className="font-mono text-[10.5px] uppercase tracking-[0.16em]" style={{ color }}>
        {shut ? 'Pass likely shut' : 'Pass may be shut'}
      </p>
      <h3 className="mt-1 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ink">
        {pass.name} ({height}) in {month}
      </h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2 [text-wrap:pretty]">
        You’d reach it around {at.time}{at.day === 'Today' ? '' : at.day === 'Tomorrow' ? ' tomorrow' : ` on ${at.day}`}. It carries the {pass.road} road and is{' '}
        {pass.season}. Route engines don’t know when snow shuts it, so Payanam marks it {shut ? 'No-go' : 'Severe'}. Check BRO and
        local updates before you go.
      </p>
    </motion.section>
  );
}
