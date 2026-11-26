'use client';

import React, { useEffect, useRef, useState } from 'react';

interface MurukkuIntroSplashProps {
  onComplete: () => void;
  autoDismissMs?: number;
}

/**
 * Murukku Crack & Crunch Introductory Splash Animation
 * Shows the procedural hand-pressed Murukku coil, crackline,
 * "மொறுக்!" bursting pop, crumbs, and reveal of கைமணம்.
 */
export function MurukkuIntroSplash({
  onComplete,
  autoDismissMs = 3800,
}: MurukkuIntroSplashProps) {
  const [isExiting, setIsExiting] = useState(false);
  const [isSkipped, setIsSkipped] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const generatedRef = useRef(false);

  useEffect(() => {
    if (generatedRef.current) return;
    generatedRef.current = true;

    // Check prefers-reduced-motion or saveData
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData =
      typeof navigator !== 'undefined' &&
      (navigator as any).connection &&
      (navigator as any).connection.saveData;

    if (prefersReducedMotion || saveData) {
      setIsSkipped(true);
      setIsDone(true);
      const t = setTimeout(() => {
        setIsExiting(true);
        setTimeout(onComplete, 350);
      }, 800);
      return () => clearTimeout(t);
    }

    // Deterministic procedural Murukku generation from brief
    let s = 11;
    function rnd() {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    }

    const cx = 200,
      cy = 130,
      P: [number, number][] = [];
    // Hand-pressed coil: wobbly radius, slightly oval, ~5 turns
    for (let t = 0.5; t <= 4.1 * 6.2832; t += 0.1) {
      const r =
        9 +
        (23.5 * t) / 6.2832 +
        3.2 * Math.sin(2.3 * t + 1) +
        2 * Math.sin(5.7 * t);
      P.push([cx + 1.03 * r * Math.cos(t), cy + 0.97 * r * Math.sin(t)]);
    }

    function off(o: number) {
      let d = '';
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)],
          b = P[Math.min(P.length - 1, i + 1)];
        const tx = b[0] - a[0],
          ty = b[1] - a[1];
        const l = Math.hypot(tx, ty) || 1;
        d +=
          (i ? 'L' : 'M') +
          (P[i][0] - (ty / l) * o).toFixed(1) +
          ',' +
          (P[i][1] + (tx / l) * o).toFixed(1);
      }
      return d;
    }

    function pth(o: number, c: string, w: number, op?: number) {
      return (
        '<path class="rp" d="' +
        off(o) +
        '" stroke="' +
        c +
        '" stroke-width="' +
        w +
        '" opacity="' +
        (op || 1) +
        '"/>'
      );
    }

    // Lit from top-left: each layer is shifted so every coil reads as a round, fried tube
    function tp(dx: string, c: string, w: number, op?: number) {
      return '<g transform="translate(' + dx + ')">' + pth(0, c, w, op) + '</g>';
    }

    let rope =
      tp('2,3', '#7a4710', 29, 0.5) +
      pth(0, '#cf9540', 25) +
      tp('2.5,3', '#b87626', 17, 0.85) +
      pth(0, '#e9bd5f', 14, 0.95) +
      tp('-3.5,-3.5', '#f7dc92', 7, 0.9) +
      tp('-4.5,-4.5', '#fff3c4', 2.6, 0.8);

    // Sesame / cumin specks and oil sheen
    for (let i = 0; i < 150; i++) {
      const p = P[Math.floor(rnd() * P.length)];
      const k = rnd(),
        a = rnd() * 6.28,
        q = rnd() * 8;
      const x = (p[0] + q * Math.cos(a)).toFixed(1);
      const y = (p[1] + q * Math.sin(a)).toFixed(1);
      const rot = Math.round(rnd() * 180);
      const f =
        k < 0.55
          ? '#9a5a18'
          : k < 0.8
          ? '#fbe6a6'
          : k < 0.93
          ? '#fff2cf'
          : '#3b1e08';
      const rx =
        k < 0.55
          ? 0.9 + rnd() * 1.3
          : k < 0.8
          ? 1.2 + rnd() * 1.2
          : k < 0.93
          ? 2.1
          : 1.2;
      const op = k < 0.55 ? 0.45 : k < 0.8 ? 0.6 : 0.95;
      rope +=
        '<ellipse cx="' +
        x +
        '" cy="' +
        y +
        '" rx="' +
        rx.toFixed(1) +
        '" ry="' +
        (rx * (k < 0.93 ? 0.6 : 0.5)).toFixed(1) +
        '" fill="' +
        f +
        '" opacity="' +
        op +
        '" transform="rotate(' +
        rot +
        ' ' +
        x +
        ' ' +
        y +
        ')"/>';
    }

    // Jagged crack line + broken-edge bands showing pale dough inside
    const C: [number, number][] = [];
    for (let y = 0; y <= 300; y += 15) {
      C.push([200 + (rnd() - 0.5) * 14 + 3 * Math.sin(y / 20), y]);
    }

    function poly(a: [number, number][]) {
      return a
        .map(function (q, i) {
          return (i ? 'L' : 'M') + q[0].toFixed(1) + ',' + q[1].toFixed(1);
        })
        .join('');
    }

    function band(sg: number) {
      const back = C.slice()
        .reverse()
        .map(function (q) {
          return [q[0] + sg * (5 + rnd() * 7), q[1]] as [number, number];
        });
      return poly(C.concat(back)) + 'Z';
    }

    const defsEl = document.getElementById('mur-defs');
    const glEl = document.getElementById('mur-gl');
    const grEl = document.getElementById('mur-gr');
    const ckEl = document.getElementById('mur-ck');
    const buEl = document.getElementById('mur-bu');
    const crumbsEl = document.getElementById('mur-crumbs');

    if (defsEl && glEl && grEl && ckEl && buEl && crumbsEl) {
      defsEl.innerHTML =
        '<g id="mur-rope">' +
        rope +
        '</g><path id="mur-cream" class="rp" d="' +
        off(0) +
        '" stroke="#f6e3b0" stroke-width="23"/>' +
        '<clipPath id="mur-cl"><path d="M0,0' +
        poly(C).replace('M', 'L') +
        'L0,300Z"/></clipPath>' +
        '<clipPath id="mur-cr"><path d="M400,0' +
        poly(C).replace('M', 'L') +
        'L400,300Z"/></clipPath>' +
        '<clipPath id="mur-bl"><path d="' +
        band(-1) +
        '"/></clipPath><clipPath id="mur-br"><path d="' +
        band(1) +
        '"/></clipPath>' +
        '<mask id="mur-rm" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="300"><path class="rp" d="' +
        off(0) +
        '" stroke="#fff" stroke-width="24"/></mask>';

      glEl.innerHTML =
        '<use href="#mur-rope"/><g clip-path="url(#mur-bl)"><use href="#mur-cream"/></g>';
      grEl.innerHTML =
        '<use href="#mur-rope"/><g clip-path="url(#mur-br)"><use href="#mur-cream"/></g>';
      ckEl.innerHTML =
        '<path class="crackline rp" pathLength="1" mask="url(#mur-rm)" d="' +
        poly(C) +
        '" stroke="#5a2c08" stroke-width="2.4"/>';

      let bs = '';
      for (let b = 0; b < 12; b++) {
        const an = b * 0.5236 + 0.1,
          r1 = 58 + (b % 2) * 8,
          r2 = 82 + (b % 2) * 16;
        bs +=
          '<line x1="' +
          (200 + r1 * Math.cos(an)).toFixed(1) +
          '" y1="' +
          (130 + r1 * Math.sin(an)).toFixed(1) +
          '" x2="' +
          (200 + r2 * Math.cos(an)).toFixed(1) +
          '" y2="' +
          (130 + r2 * Math.sin(an)).toFixed(1) +
          '"/>';
      }
      buEl.innerHTML = bs;

      // Irregular flying crumbs
      const ns = 'http://www.w3.org/2000/svg';
      const cols = ['#c98a2e', '#f3dfa8', '#8a4b14', '#e0a03a'];
      crumbsEl.innerHTML = '';
      for (let j = 0; j < 22; j++) {
        const bx = 196 + rnd() * 14,
          by = 55 + rnd() * 160,
          z = 1.6 + rnd() * 4.5,
          pts: string[] = [];
        for (let m = 0; m < 5; m++) {
          const an = m * 1.2566 + rnd() * 0.5,
            rr = z * (0.6 + rnd() * 0.6);
          pts.push(
            (bx + rr * Math.cos(an)).toFixed(1) +
              ',' +
              (by + rr * Math.sin(an)).toFixed(1)
          );
        }
        const e = document.createElementNS(ns, 'polygon');
        e.setAttribute('class', 'crumb');
        e.setAttribute('points', pts.join(' '));
        e.setAttribute('fill', cols[j % 4]);
        e.style.setProperty('--dx', Math.round((rnd() - 0.5) * 110) + 'px');
        e.style.setProperty('--r', Math.round((rnd() - 0.5) * 300) + 'deg');
        e.style.setProperty('--dl', Math.round(720 + rnd() * 290) + 'ms');
        crumbsEl.appendChild(e);
      }
    }

    // Auto-complete intro and transition to home page
    const timer = setTimeout(() => {
      handleComplete();
    }, autoDismissMs);

    return () => clearTimeout(timer);
  }, [autoDismissMs]);

  function handleComplete() {
    setIsDone(true);
    setIsExiting(true);
    setTimeout(() => {
      onComplete();
    }, 450);
  }

  function handleSkip(e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    setIsSkipped(true);
    setIsDone(true);
    setIsExiting(true);
    setTimeout(() => {
      onComplete();
    }, 350);
  }

  return (
    <div
      onClick={handleSkip}
      className={`murukku-splash-overlay ${isExiting ? 'is-exiting' : ''} ${
        isSkipped ? 'skipped' : ''
      } ${isDone ? 'done' : ''}`}
      role="banner"
      aria-label="கைமணம் Murukku Crunch Intro"
    >
      <button
        type="button"
        className="skip"
        onClick={handleSkip}
        aria-label="Skip intro animation"
      >
        தவிர் · Skip
      </button>

      <div className="hero" aria-label="கைமணம்">
        <svg className="mur" viewBox="0 0 400 300" aria-hidden="true">
          <defs id="mur-defs"></defs>
          <ellipse className="gshadow" cx="200" cy="246" rx="108" ry="9" />
          <g className="jolt">
            <g className="half l" clipPath="url(#mur-cl)">
              <g id="mur-gl"></g>
            </g>
            <g className="half r" clipPath="url(#mur-cr)">
              <g id="mur-gr"></g>
            </g>
            <g id="mur-ck"></g>
            <g id="mur-crumbs"></g>
          </g>
          <g className="burst" id="mur-bu"></g>
          <circle className="ring" cx="200" cy="130" r="30" />
        </svg>

        <div className="pop" aria-hidden="true">
          மொறுக்!
        </div>

        <div className="mark">
          <h1 className="font-tamil">கைமணம்</h1>
          <svg className="thread" viewBox="0 0 170 8" aria-hidden="true">
            <path d="M2 4 C 40 0, 80 8, 120 4 S 160 4, 168 4" />
          </svg>
        </div>
      </div>

      <p className="tag font-tamil">
        <span>கிராமத்து மணம்,</span> <span>பாட்டியின் கைப்பக்குவம்,</span>{' '}
        <span>அன்பும் மொறுமொறுப்பும்!</span>
      </p>

      <div className="mt-4 text-xs font-mono text-[#4A5163] tracking-wider opacity-60">
        Click anywhere to enter &rarr;
      </div>
    </div>
  );
}
