'use client';

import React from 'react';
import { Wheat, CookingPot, PackageCheck, Truck } from 'lucide-react';

interface JourneyStripProps {
  currentStep?: 1 | 2 | 3 | 4;
  className?: string;
}

const STEPS = [
  { id: 1, labelTa: 'மூலப்பொருள்', labelEn: 'Ingredients', icon: Wheat },
  { id: 2, labelTa: 'உற்பத்தி', labelEn: 'Batch Run', icon: CookingPot },
  { id: 3, labelTa: 'பாக்கெட்', labelEn: 'Packaging', icon: PackageCheck },
  { id: 4, labelTa: 'அனுப்புதல்', labelEn: 'Dispatch', icon: Truck },
];

export function JourneyStrip({ currentStep = 4, className = '' }: JourneyStripProps) {
  return (
    <div className={`w-full py-4 select-none ${className}`}>
      <div className="relative flex items-center justify-between max-w-2xl mx-auto px-4">
        {/* Continuous Gold Suzhal Thread Connector */}
        <div className="absolute top-1/2 left-8 right-8 -translate-y-1/2 h-[2.5px] bg-[#E2E4E9] z-0">
          <div
            className="h-full bg-[#D9A21B] transition-all duration-320 ease-suzhal"
            style={{
              width: `${((currentStep - 1) / (STEPS.length - 1)) * 100}%`,
            }}
          />
        </div>

        {/* Four Journey Nodes */}
        {STEPS.map((step) => {
          const Icon = step.icon;
          const isDone = step.id <= currentStep;
          const isCurrent = step.id === currentStep;

          return (
            <div key={step.id} className="relative z-10 flex flex-col items-center group">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 border-2 ${
                  isCurrent
                    ? 'bg-[#23386B] border-[#D9A21B] text-white ring-4 ring-[#D9A21B]/20 scale-105'
                    : isDone
                    ? 'bg-[#23386B] border-[#23386B] text-white'
                    : 'bg-white border-[#E2E4E9] text-[#4A5163]'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="mt-2 text-center">
                <span className="block font-tamil font-bold text-xs text-[#1B1F2A] leading-tight">
                  {step.labelTa}
                </span>
                <span className="block text-[10px] text-[#4A5163] font-medium uppercase tracking-wider">
                  {step.labelEn}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
