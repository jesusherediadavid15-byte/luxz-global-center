type PanelSession = {
  panel: HTMLElement;
  backdrop: HTMLElement;
  trigger: HTMLElement;
  previousOverflow: string;
  inertStates: Map<HTMLElement, boolean>;
  onKeydown: (event: KeyboardEvent) => void;
  onBackdropClick: (event: MouseEvent) => void;
};

let activeSession: PanelSession | null = null;

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

function getFocusableElements(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    element =>
      !element.closest('[hidden]') &&
      element.getAttribute('aria-hidden') !== 'true' &&
      element.tabIndex >= 0 &&
      element.getClientRects().length > 0
  );
}

function focusFirst(panel: HTMLElement): void {
  (getFocusableElements(panel)[0] ?? panel).focus();
}

export function closePanel(restoreFocus = true): void {
  const session = activeSession;
  if (!session) return;

  activeSession = null;
  document.removeEventListener('keydown', session.onKeydown);
  session.backdrop.removeEventListener('click', session.onBackdropClick);
  session.panel.hidden = true;
  session.backdrop.hidden = true;
  session.panel.classList.remove('open');
  session.backdrop.classList.remove('open');
  session.panel.removeAttribute('aria-modal');
  document.body.style.overflow = session.previousOverflow;

  session.inertStates.forEach((wasInert, element) => {
    element.inert = wasInert;
  });

  if (restoreFocus && session.trigger.isConnected) session.trigger.focus();
}

export function openPanel(
  panel: HTMLElement,
  backdrop: HTMLElement,
  trigger: HTMLElement
): void {
  closePanel(false);

  const inertStates = new Map<HTMLElement, boolean>();
  Array.from(document.body.children).forEach(child => {
    if (!(child instanceof HTMLElement) || child === panel || child === backdrop) return;
    inertStates.set(child, child.inert);
    child.inert = true;
  });

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
      return;
    }

    if (event.key !== 'Tab') return;
    const focusable = getFocusableElements(panel);
    if (!focusable.length) {
      event.preventDefault();
      panel.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || active === panel)) {
      event.preventDefault();
      first.focus();
    }
  };

  const onBackdropClick = (event: MouseEvent): void => {
    if (event.target === backdrop) closePanel();
  };

  activeSession = {
    panel,
    backdrop,
    trigger,
    previousOverflow: document.body.style.overflow,
    inertStates,
    onKeydown,
    onBackdropClick
  };

  panel.hidden = false;
  backdrop.hidden = false;
  panel.classList.add('open');
  backdrop.classList.add('open');
  panel.setAttribute('aria-modal', 'true');
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKeydown);
  backdrop.addEventListener('click', onBackdropClick);
  requestAnimationFrame(() => {
    if (activeSession?.panel === panel) focusFirst(panel);
  });
}
