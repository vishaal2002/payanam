import { motion } from 'motion/react';
import { config } from '../../config/env';
import { BRAND_IDS } from '../../lib/brand';
import { SPRING } from '../../lib/motion';

/** The hand-off flight: no crossfade, so the arriving copy is solid the whole way. */
const FLIGHT = { layoutCrossfade: false, transition: { layout: SPRING.travel } } as const;

/** Mark: an Indian highway milestone, white stone with a yellow NH cap. */
export function BrandMark({ size = 20, className = '' }: Readonly<{ size?: number; className?: string }>) {
  return (
    <svg width={size} height={size * 1.2} viewBox="0 0 20 24" className={className} aria-hidden>
      <path d="M2 23V9a8 8 0 0 1 16 0v14Z" fill="var(--raised)" stroke="currentColor" strokeWidth="1.6" />
      <path d="M2.8 9a7.2 7.2 0 0 1 14.4 0Z" fill="var(--milestone)" />
      <path d="M6 14.5h8M7.5 18h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Name in Latin and Tamil script beside the milestone. `shared` lets the splash hand its lockup over. */
export function Wordmark({ shared = false }: Readonly<{ shared?: boolean }>) {
  return (
    <span className="inline-flex items-center gap-2.5 text-ink">
      <motion.span layoutId={shared ? BRAND_IDS.mark : undefined} {...(shared ? FLIGHT : {})} className="inline-flex">
        <BrandMark />
      </motion.span>
      <motion.span layoutId={shared ? BRAND_IDS.name : undefined} {...(shared ? FLIGHT : {})} className="display text-[20px] leading-none [text-wrap:nowrap]">
        {config.appName}
      </motion.span>
      <motion.span
        className="font-tamil text-[13px] text-ink-3"
        lang="ta"
        initial={shared ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.55, duration: 0.4 }}
      >
        பயணம்
      </motion.span>
    </span>
  );
}
