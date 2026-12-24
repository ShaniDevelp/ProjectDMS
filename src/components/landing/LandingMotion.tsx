"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useEffect } from "react";

gsap.registerPlugin(ScrollTrigger, SplitText);

/** All the motion of the landing page. Renders nothing; it finds its targets by data-* attributes. */
export function LandingMotion() {
  useEffect(() => {
    const html = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(pointer: fine)").matches;
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    let ctx: gsap.Context | undefined;
    let gone = false;

    // Header hides while scrolling down and returns on the way up. Useful whatever the motion preference.
    const header = document.querySelector<HTMLElement>("[data-header]");
    const headerTrigger = header
      ? ScrollTrigger.create({
          start: "top -120",
          onUpdate: (self) => header.classList.toggle("-translate-y-full", self.direction === 1 && self.scroll() > 500),
          onToggle: (self) => header.classList.toggle("is-scrolled", self.isActive),
        })
      : null;

    if (!reduce) {
      html.classList.add("motion-ready");
      // Wait for the fonts so lines are split where they really break.
      document.fonts.ready.then(() => {
        if (gone) return;
        ctx = gsap.context(() => {
          // ---- Headlines: words rise out of a line mask ----
          document.querySelectorAll<HTMLElement>("[data-split]").forEach((el) => {
            const split = SplitText.create(el, { type: "lines,words", mask: "lines", linesClass: "pb-[0.1em]" });
            gsap.set(el, { opacity: 1 });
            const hero = el.dataset.split === "hero";
            gsap.from(split.words, {
              yPercent: 115,
              duration: 1.25,
              ease: "expo.out",
              stagger: 0.055,
              delay: hero ? 0.2 : 0,
              scrollTrigger: hero ? undefined : { trigger: el, start: "top 85%", once: true },
            });
          });

          gsap.fromTo("[data-hero-in]", { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 1, ease: "expo.out", stagger: 0.1, delay: 0.7 });
          gsap.fromTo("[data-header-row]", { y: -20, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease: "expo.out", delay: 0.1 });

          // ---- Ticker bar ----
          document.querySelectorAll<HTMLElement>("[data-marquee]").forEach((track) => {
            gsap.to(track, { xPercent: -50, duration: 34, ease: "none", repeat: -1 });
          });

          // ---- Hand-drawn underline under the accent words of the headline ----
          const accents = document.querySelectorAll<HTMLElement>("[data-accent]");
          const squiggle = document.querySelector<SVGSVGElement>("[data-squiggle]");
          if (accents.length && squiggle) {
            const place = () => {
              const rects: DOMRect[] = [];
              accents.forEach((a) => {
                const range = document.createRange();
                range.selectNodeContents(a);
                rects.push(...Array.from(range.getClientRects()).filter((r) => r.width > 2));
              });
              if (!rects.length) return;
              const bottom = Math.max(...rects.map((r) => r.bottom));
              const line = rects.filter((r) => Math.abs(r.bottom - bottom) < 6);
              const left = Math.min(...line.map((r) => r.left));
              const right = Math.max(...line.map((r) => r.right));
              const host = (squiggle.parentElement as HTMLElement).getBoundingClientRect();
              squiggle.style.left = `${left - host.left}px`;
              squiggle.style.width = `${right - left}px`;
              squiggle.style.top = `${bottom - host.top - 2}px`;
            };
            // Measure once the words have settled (they start below their line mask).
            gsap.delayedCall(1.4, place);
            window.addEventListener("resize", place);
            gsap.set(squiggle, { opacity: 1 });
            const path = squiggle.querySelector<SVGPathElement>("[data-draw]");
            if (path) {
              const len = path.getTotalLength();
              gsap.fromTo(path, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 1.1, ease: "power3.inOut", delay: 1.6 });
            }
          }

          // ---- Hero statement of account: rows post one by one, then it balances ----
          const ledger = document.querySelector<HTMLElement>("[data-ledger]");
          if (ledger) {
            const rows = ledger.querySelectorAll<HTMLElement>("[data-row]");
            const bal = ledger.querySelector<HTMLElement>("[data-balance]");
            const stamp = ledger.querySelector<HTMLElement>("[data-stamp]");
            gsap.set(rows, { autoAlpha: 0, y: 14 });
            if (stamp) gsap.set(stamp, { autoAlpha: 0, scale: 1.7, rotate: -14 });
            const tl = gsap.timeline({ delay: 1 });
            tl.fromTo(ledger, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 1.1, ease: "expo.out" });
            tl.to(rows, { autoAlpha: 1, y: 0, duration: 0.6, ease: "power3.out", stagger: 0.38 }, "-=0.5");
            if (bal) {
              const target = Number(bal.dataset.balance);
              const o = { v: 0 };
              tl.to(o, { v: target, duration: 1.4, ease: "power2.out", onUpdate: () => (bal.textContent = Math.round(o.v).toLocaleString("en-US")) }, "<0.4");
            }
            if (stamp) tl.to(stamp, { autoAlpha: 1, scale: 1, rotate: -6, duration: 0.5, ease: "back.out(2.4)" }, ">-0.1");
          }

          // ---- Statement: words light up as you scroll through it ----
          document.querySelectorAll<HTMLElement>("[data-statement]").forEach((el) => {
            const split = SplitText.create(el, { type: "words" });
            gsap.fromTo(
              split.words,
              { opacity: 0.16 },
              { opacity: 1, ease: "none", stagger: 0.12, scrollTrigger: { trigger: el, start: "top 78%", end: "bottom 48%", scrub: 0.6 } },
            );
          });

          // ---- Scroll reveals ----
          ScrollTrigger.batch("[data-reveal]", {
            start: "top 90%",
            once: true,
            onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 1.1, ease: "expo.out", stagger: 0.09, overwrite: true }),
          });

          // ---- Counters ----
          document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
            const target = parseFloat(el.dataset.count!);
            const o = { v: 0 };
            gsap.to(o, {
              v: target,
              duration: 1.8,
              ease: "power2.out",
              scrollTrigger: { trigger: el, start: "top 92%", once: true },
              onUpdate: () => (el.textContent = Math.round(o.v).toLocaleString("en-US")),
            });
          });

          // ---- Getting started: the line draws as you scroll ----
          document.querySelectorAll<HTMLElement>("[data-line]").forEach((line) => {
            gsap.fromTo(
              line,
              { scaleX: 0 },
              { scaleX: 1, ease: "none", transformOrigin: "left center", scrollTrigger: { trigger: line.parentElement, start: "top 75%", end: "bottom 45%", scrub: 0.6 } },
            );
          });

          // ---- Magnetic buttons ----
          if (fine) {
            document.querySelectorAll<HTMLElement>("[data-magnetic]").forEach((el) => {
              const x = gsap.quickTo(el, "x", { duration: 0.5, ease: "power3.out" });
              const y = gsap.quickTo(el, "y", { duration: 0.5, ease: "power3.out" });
              el.addEventListener("pointermove", (e) => {
                const r = el.getBoundingClientRect();
                x((e.clientX - r.left - r.width / 2) * 0.22);
                y((e.clientY - r.top - r.height / 2) * 0.3);
              });
              el.addEventListener("pointerleave", () => {
                x(0);
                y(0);
              });
            });
          }

          // ---- The day: pinned, one step at a time as you scroll (wide screens only) ----
          const story = document.querySelector<HTMLElement>("[data-story]");
          if (story && wide) {
            const panels = gsap.utils.toArray<HTMLElement>("[data-story-panel]", story);
            const ticks = gsap.utils.toArray<HTMLElement>("[data-story-tick]", story);
            const fills = gsap.utils.toArray<HTMLElement>("[data-story-fill]", story);
            story.classList.add("is-pinned");
            gsap.set(panels, { autoAlpha: 0, y: 48 });
            gsap.set(panels[0], { autoAlpha: 1, y: 0 });
            gsap.set(ticks[0], { opacity: 1 });
            gsap.set(fills, { scaleX: 0 });
            const n = panels.length;
            const tl = gsap.timeline({
              defaults: { ease: "none" },
              scrollTrigger: { trigger: story, start: "top top", end: `+=${n * 850}`, pin: true, scrub: 0.5, anticipatePin: 1 },
            });
            for (let i = 0; i < n; i++) {
              tl.to(fills[i], { scaleX: 1, duration: 1 }, i);
              if (i > 0) {
                tl.to(panels[i - 1], { autoAlpha: 0, y: -48, duration: 0.25 }, i - 0.25)
                  .to(ticks[i - 1], { opacity: 0.4, duration: 0.25 }, i - 0.25)
                  .fromTo(panels[i], { autoAlpha: 0, y: 48 }, { autoAlpha: 1, y: 0, duration: 0.25 }, i - 0.05)
                  .to(ticks[i], { opacity: 1, duration: 0.25 }, i - 0.05);
              }
            }
            ScrollTrigger.refresh();
          }

          // ---- Opened with a #section link: jump there once pinning has set the final page height ----
          const target = window.location.hash ? document.querySelector<HTMLElement>(window.location.hash) : null;
          if (target) {
            ScrollTrigger.refresh();
            window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - 24, behavior: "instant" });
          }
        });
      });
    }

    return () => {
      gone = true;
      ctx?.revert();
      headerTrigger?.kill();
      html.classList.remove("motion-ready");
      document.querySelector("[data-story]")?.classList.remove("is-pinned");
    };
  }, []);

  return null;
}
