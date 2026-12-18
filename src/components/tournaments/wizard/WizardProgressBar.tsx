'use client';

import React from 'react';
import { CheckCircle } from 'lucide-react';
import { useLanguage } from '@/i18n';
import s from './wizard.module.css';

interface WizardProgressBarProps {
  currentStep: 1 | 2 | 3 | 4;
  setCurrentStep: (step: 1 | 2 | 3 | 4) => void;
}

export function WizardProgressBar({ currentStep, setCurrentStep }: WizardProgressBarProps) {
  const { t } = useLanguage();
  const cT = t.adminCreator;

  const steps = [
    { step: 1 as const, title: cT.step1Title, desc: cT.step1Desc },
    { step: 2 as const, title: cT.step2Title, desc: cT.step2Desc },
    { step: 3 as const, title: cT.step3Title, desc: cT.step3Desc },
    { step: 4 as const, title: cT.step4Title, desc: cT.step4Desc },
  ];

  return (
    <div className={s.stepper} role="tablist" aria-label="Các bước tạo giải">
      {steps.map((item) => {
        const state =
          currentStep === item.step ? 'active' : currentStep > item.step ? 'done' : 'pending';
        return (
          <button
            key={item.step}
            type="button"
            role="tab"
            aria-selected={currentStep === item.step}
            data-state={state}
            onClick={() => setCurrentStep(item.step)}
            className={s.stepBtn}
          >
            <div className={s.stepTop}>
              <span className={s.stepTitle}>{item.title}</span>
              <span className={s.stepNum}>
                {currentStep > item.step ? <CheckCircle size={15} /> : item.step}
              </span>
            </div>
            <div className={s.stepDesc}>{item.desc}</div>
          </button>
        );
      })}
    </div>
  );
}
