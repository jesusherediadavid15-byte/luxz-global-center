export function clearFieldError(input: HTMLElement): void {
  const errorId = `${input.id}-error`;
  document.getElementById(errorId)?.remove();
  input.removeAttribute('aria-invalid');

  const describedBy = (input.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(id => id && id !== errorId);
  if (describedBy.length) input.setAttribute('aria-describedby', describedBy.join(' '));
  else input.removeAttribute('aria-describedby');
}

export function setFieldError(input: HTMLElement, message: string): void {
  clearFieldError(input);
  const error = document.createElement('span');
  error.id = `${input.id}-error`;
  error.className = 'field-error';
  error.setAttribute('role', 'alert');
  error.textContent = message;
  input.insertAdjacentElement('afterend', error);

  input.setAttribute('aria-invalid', 'true');
  const describedBy = (input.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean);
  input.setAttribute('aria-describedby', [...describedBy, error.id].join(' '));
  input.focus();
}

export function clearFieldErrors(container: ParentNode): void {
  container.querySelectorAll<HTMLElement>('[aria-invalid="true"]').forEach(clearFieldError);
}
