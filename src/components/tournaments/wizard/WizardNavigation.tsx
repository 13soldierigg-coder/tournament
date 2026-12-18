'use client';

import React from 'react';
import { ArrowLeft, ArrowRight, Trophy } from 'lucide-react';
import { useLanguage } from '@/i18n';
import s from './wizard.module.css';

interface WizardNavigationProps {
  currentStep: 1 | 2 | 3 | 4;
  setCurrentStep: (step: 1 | 2 | 3 | 4) => void;
  isEditMode: boolean;
  isSubmitting: boolean;
  isLoadingExisting: boolean;
  onSave: () => void;
}

export function WizardNavigation({
  currentStep,
  setCurrentStep,
  isEditMode,
  isSubmitting,
  isLoadingExisting,
  onSave,
}: WizardNavigationProps) {
  const { t, locale } = useLanguage();
  const isEn = locale === 'en';
  const cT = t.adminCreator;

  return (
    <div className={s.navBar}>
      {currentStep > 1 ? (
        <button
          type="button"
          onClick={() => setCurrentStep((currentStep - 1) as 1 | 2 | 3 | 4)}
          className={s.prevBtn}
        >
          <ArrowLeft />
          {cT.prevStep}
        </button>
      ) : (
        <div />
      )}

      {currentStep < 4 ? (
        <button
          type="button"
          onClick={() => setCurrentStep((currentStep + 1) as 1 | 2 | 3 | 4)}
          className={s.nextBtn}
        >
          {cT.nextStep}
          <ArrowRight />
        </button>
      ) : (
        <button
          type="button"
          onClick={onSave}
          disabled={isSubmitting || isLoadingExisting}
          className={s.saveBtn}
        >
          <Trophy />
          {isSubmitting
            ? isEditMode
              ? isEn
                ? 'Saving Changes…'
                : 'Đang lưu cập nhật…'
              : cT.savingButton
            : isEditMode
              ? isEn
                ? 'Save Changes'
                : 'Lưu thay đổi giải đấu'
              : cT.saveTournamentButton}
        </button>
      )}
    </div>
  );
}
