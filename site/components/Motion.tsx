'use client'
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react'
import type { ReactNode } from 'react'

/** Loads only the motion the parts use, and turns movement off for people who ask for that. */
export const Motion = ({ children }: { children: ReactNode }) => <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user">{children}</MotionConfig></LazyMotion>
