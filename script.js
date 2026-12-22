(() => {
  'use strict';

  const STORAGE_KEY = 'color-scheme';
  const prefersReducedMotion = () =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const prefersDarkScheme = () =>
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  /**
   * Read from localStorage safely (may throw in restricted privacy contexts).
   */
  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  /**
   * Write or remove a localStorage entry safely.
   */
  function writeStorage(key, value) {
    try {
      if (value === null) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
      }
    } catch {
      // Ignore storage errors so theme updates still apply for this session.
    }
  }

  /**
   * Two-state theme toggle synced with <meta name="color-scheme"> and other tabs.
   */
  function initThemeToggle() {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const button = document.getElementById('theme-toggle');
    if (!meta || !button) return;

    const getStored = () => {
      const value = readStorage(STORAGE_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    };

    const getRenderedScheme = () => {
      const stored = getStored();
      if (stored) return stored;
      return prefersDarkScheme() ? 'dark' : 'light';
    };

    const applyScheme = (scheme) => {
      meta.content = scheme ?? 'light dark';
      const rendered = scheme ?? (prefersDarkScheme() ? 'dark' : 'light');
      const next = rendered === 'dark' ? 'light' : 'dark';
      button.setAttribute('aria-pressed', String(rendered === 'dark'));
      button.setAttribute('aria-label', `Switch to ${next} theme`);
    };

    applyScheme(getStored());

    button.addEventListener('click', () => {
      const rendered = getRenderedScheme();
      const target = rendered === 'dark' ? 'light' : 'dark';
      const system = prefersDarkScheme() ? 'dark' : 'light';
      // Store only when diverging from the current OS preference.
      const nextStored = target === system ? null : target;
      writeStorage(STORAGE_KEY, nextStored);
      applyScheme(nextStored);
    });

    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY) {
        applyScheme(getStored());
      }
    });

    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    darkQuery.addEventListener('change', () => {
      // Keep any explicit stored override; refresh button label when following OS.
      if (!getStored()) applyScheme(null);
    });
  }

  /**
   * Reading progress indicator fallback for browsers without scroll-driven animations.
   */
  function initScrollProgress() {
    const bar = document.getElementById('scroll-progress');
    if (!bar) return;

    if (CSS.supports && CSS.supports('animation-timeline: scroll()')) {
      return;
    }

    let ticking = false;
    const update = () => {
      const scrollable =
        document.documentElement.scrollHeight - window.innerHeight;
      const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
      bar.style.transform = `scaleX(${ratio})`;
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(update);
        ticking = true;
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    update();
  }

  /**
   * Highlight the active navigation link matching the currently visible section.
   */
  function initScrollSpy() {
    const navLinks = Array.from(document.querySelectorAll('header nav .links a[href^="#"]'));
    if (navLinks.length === 0) return;

    const sections = navLinks
      .map((link) => document.querySelector(link.getAttribute('href')))
      .filter(Boolean);

    if (sections.length === 0) return;

    const supportsNative = CSS.supports && CSS.supports('scroll-target-group: auto');

    if (supportsNative) {
      const syncAriaCurrent = () => {
        const currentLink = document.querySelector('header nav .links a:target-current');
        navLinks.forEach((link) => {
          if (link === currentLink) {
            link.setAttribute('aria-current', 'true');
          } else {
            link.removeAttribute('aria-current');
          }
        });
      };

      syncAriaCurrent();
      document.addEventListener('scrollend', syncAriaCurrent, { passive: true });
      window.addEventListener('hashchange', () => window.requestAnimationFrame(syncAriaCurrent));
      return;
    }

    const setActive = (id) => {
      navLinks.forEach((link) => {
        const isActive = link.getAttribute('href') === `#${id}`;
        link.classList.toggle('target-current', isActive);
        if (isActive) {
          link.setAttribute('aria-current', 'true');
        } else {
          link.removeAttribute('aria-current');
        }
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: '-45% 0px -45% 0px', threshold: 0 }
    );

    sections.forEach((section) => observer.observe(section));
  }

  /**
   * Interactive category filtering for the Technical & Creative Skills grid.
   */
  function initSkillsFilter() {
    const toolbar = document.querySelector('.filter-bar');
    const grid = document.querySelector('.skills-grid');
    const status = document.getElementById('skills-status');
    if (!toolbar || !grid) return;

    const buttons = Array.from(toolbar.querySelectorAll('button[data-filter]'));
    const cards = Array.from(grid.querySelectorAll('article[data-category]'));
    if (buttons.length === 0 || cards.length === 0) return;

    const applyFilter = (category) => {
      let visibleCount = 0;

      cards.forEach((card) => {
        const matches = category === 'all' || card.dataset.category === category;
        card.hidden = !matches;
        if (matches) visibleCount += 1;
      });

      grid.classList.toggle('is-filtered', category !== 'all');

      buttons.forEach((btn) => {
        const isSelected = btn.dataset.filter === category;
        btn.setAttribute('aria-pressed', String(isSelected));
      });

      if (status) {
        status.textContent =
          category === 'all'
            ? `Showing all ${cards.length} skill areas`
            : `Showing ${visibleCount} of ${cards.length} skill areas`;
      }
    };

    toolbar.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-filter]');
      if (!button) return;
      applyFilter(button.dataset.filter);
    });

    applyFilter('all');
  }

  /**
   * Copy buttons using Invoker Commands with progressive-enhancement fallback.
   */
  function initCopyButtons() {
    const timers = new WeakMap();
    let lastMessage = '';

    const legacyCopy = (text) => {
      const previousFocus = document.activeElement;
      const field = Object.assign(document.createElement('textarea'), { value: text });
      field.setAttribute('readonly', '');
      field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
      document.body.append(field);
      field.select();
      try {
        return document.execCommand('copy');
      } finally {
        field.remove();
        previousFocus?.focus({ preventScroll: true });
      }
    };

    const report = (button, ok) => {
      const tip = button.nextElementSibling;
      clearTimeout(timers.get(button));
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');

      let message = ok ? 'Copied' : 'Copy failed';
      // Ensure VoiceOver re-announces consecutive identical messages.
      if (message === lastMessage) message += '\u00A0';
      lastMessage = message;

      if (tip) tip.textContent = '';
      void button.offsetWidth;
      button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
      if (tip) {
        window.requestAnimationFrame(() => {
          tip.textContent = message;
        });
      }

      timers.set(
        button,
        window.setTimeout(() => {
          button.removeAttribute('data-copied');
          button.removeAttribute('data-failed');
          if (tip) tip.textContent = '';
        }, 2000)
      );
    };

    const copyFromTarget = async (button, target) => {
      const text = target.matches('input, textarea')
        ? target.value
        : target.innerText.trim();
      if (!text) return;

      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error('Clipboard API unavailable');
        }
        await navigator.clipboard.writeText(text);
        report(button, true);
      } catch {
        report(button, legacyCopy(text));
      }
    };

    if ('CommandEvent' in window) {
      document.addEventListener(
        'command',
        (event) => {
          if (event.command === '--copy' && event.source && event.target) {
            copyFromTarget(event.source, event.target);
          }
        },
        true
      );
    } else {
      document.addEventListener('click', (event) => {
        if (event.defaultPrevented) return;
        const button = event.target.closest('button[command="--copy"]');
        if (!button) return;
        const targetId = button.getAttribute('commandfor');
        const target = targetId ? document.getElementById(targetId) : null;
        if (target) copyFromTarget(button, target);
      });
    }
  }

  /**
   * Defer PDF iframe network loading until the user opens the inline preview,
   * and wire up the Print CV button.
   */
  function initCvTools() {
    const preview = document.querySelector('details.cv-preview');
    const frame = preview?.querySelector('iframe[data-src]');

    if (preview && frame) {
      const loadFrame = () => {
        if (preview.open && !frame.getAttribute('src')) {
          frame.setAttribute('src', frame.dataset.src);
        }
      };
      preview.addEventListener('toggle', loadFrame);
      loadFrame();
    }

    const printBtn = document.getElementById('print-cv-btn');
    if (printBtn) {
      printBtn.addEventListener('click', () => window.print());
    }
  }

  /**
   * Client-side validated message composer that opens a pre-filled email draft
   * and allows copying the formatted message directly.
   */
  function initContactComposer() {
    const form = document.getElementById('contact-form');
    if (!form) return;

    const nameInput = document.getElementById('msg-name');
    const emailInput = document.getElementById('msg-email');
    const bodyInput = document.getElementById('msg-body');
    const counter = document.getElementById('msg-counter');
    const status = document.getElementById('form-status');
    const copyDraftBtn = document.getElementById('copy-draft-btn');
    const maxLen = Number(bodyInput?.getAttribute('maxlength') || 600);

    const updateCounter = () => {
      if (!counter || !bodyInput) return;
      counter.textContent = `${bodyInput.value.length} / ${maxLen}`;
    };

    const setStatus = (message, isError = false) => {
      if (!status) return;
      status.textContent = message;
      status.classList.toggle('is-error', isError);
    };

    const buildDraft = () => {
      const name = nameInput.value.trim();
      const email = emailInput.value.trim();
      const body = bodyInput.value.trim();
      const subject = `Portfolio Inquiry from ${name}`;
      const fullBody = `${body}\n\n—\n${name}\nReply-to: ${email}`;
      return { subject, fullBody };
    };

    bodyInput?.addEventListener('input', updateCounter);
    updateCounter();

    form.addEventListener('submit', (event) => {
      event.preventDefault();

      if (!form.checkValidity()) {
        form.reportValidity();
        setStatus('Please complete all required fields before sending.', true);
        return;
      }

      const { subject, fullBody } = buildDraft();
      const href =
        `mailto:mahatt127@gmail.com?subject=${encodeURIComponent(subject)}` +
        `&body=${encodeURIComponent(fullBody)}`;

      setStatus('Opening your email app with the message ready to send…');
      window.location.href = href;
    });

    copyDraftBtn?.addEventListener('click', async () => {
      if (!form.checkValidity()) {
        form.reportValidity();
        setStatus('Please fill in your name, email, and message first.', true);
        return;
      }

      const { subject, fullBody } = buildDraft();
      const formatted = `To: mahatt127@gmail.com\nSubject: ${subject}\n\n${fullBody}`;

      try {
        await navigator.clipboard.writeText(formatted);
        setStatus('Message draft copied! Paste it into your email app.');
      } catch {
        setStatus('Could not access clipboard. Use "Open in Email App" instead.', true);
      }
    });
  }

  /**
   * Subtle scroll-reveal fallback for browsers without view() scroll-driven animations.
   */
  function initScrollReveal() {
    if (prefersReducedMotion()) return;
    if (
      CSS.supports &&
      CSS.supports('(animation-timeline: view()) and (animation-range: entry)')
    ) {
      return;
    }

    const targets = document.querySelectorAll('.reveal');
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );

    targets.forEach((el) => {
      el.classList.add('reveal-ready');
      observer.observe(el);
    });
  }

  /**
   * Floating Back-to-Top button visibility and smooth scroll action.
   */
  function initBackToTop() {
    const button = document.getElementById('back-to-top');
    if (!button) return;

    const toggleVisibility = () => {
      const visible = window.scrollY > 420;
      button.classList.toggle('is-visible', visible);
    };

    button.addEventListener('click', () => {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
      const brand = document.querySelector('header .brand');
      brand?.focus({ preventScroll: true });
    });

    window.addEventListener('scroll', toggleVisibility, { passive: true });
    toggleVisibility();
  }

  /**
   * Keep copyright year current automatically.
   */
  function initCurrentYear() {
    const el = document.getElementById('current-year');
    if (el) el.textContent = String(new Date().getFullYear());
  }

  function init() {
    initThemeToggle();
    initScrollProgress();
    initScrollSpy();
    initSkillsFilter();
    initCopyButtons();
    initCvTools();
    initContactComposer();
    initScrollReveal();
    initBackToTop();
    initCurrentYear();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
