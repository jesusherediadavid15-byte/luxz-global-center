import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { createAccountAdminController } from './account-admin-ui';
import { createAccountSectionsController } from './account-sections-ui';
import {
  notifyAccountSessionChange,
  registerAccountSessionBridge
} from './account-session';
import { createAccountWalletController } from './account-wallet-ui';
import { clearFieldError, setFieldError } from './form-feedback';
import { readPublicConfigResponse } from './public-config-response';
import { closePanel, openPanel } from './ui-panel';

type AccountProfile = {
  username?: string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

(() => {
  type AccountElement = HTMLElement & { value: string; checked: boolean };
  const $ = <T extends AccountElement = AccountElement>(id: string): T =>
    document.getElementById(id) as T;

  const panel = $('accountPanel');
  const backdrop = $('accountBackdrop');
  let client: SupabaseClient | null = null;
  let user: User | null = null;
  let profile: AccountProfile | null = null;
  let authSubscriptionBound = false;

  const setMessage = (id: string, text: string): void => {
    const el = document.getElementById(id);
    if (el) el.textContent = text || '';
  };

  const sections = createAccountSectionsController({
    getClient: () => client,
    hasUser: () => user !== null
  });

  const wallet = createAccountWalletController({
    getClient: () => client,
    hasUser: () => user !== null,
    setMessage,
    onPaymentApproved: () => sections.loadNotices()
  });

  const admin = createAccountAdminController({
    getClient: () => client,
    hasUser: () => user !== null,
    setMessage,
    onMutated: async () => {
      await Promise.all([wallet.loadWallet(), sections.loadOrders(), sections.loadNotices()]);
    }
  });

  function showAuth(): void {
    $('accountAuth').hidden = false;
    $('accountContent').hidden = true;
  }

  function showAccount(): void {
    $('accountAuth').hidden = true;
    $('accountContent').hidden = false;
  }

  function resetSignedOutState(): void {
    wallet.reset();
    admin.reset();
    user = null;
    profile = null;
    showAuth();
    notifyAccountSessionChange(null);
  }

  function validateAuth(signup = false): boolean {
    const email = $('authEmail');
    const username = $('authUsername');
    const password = $('authPassword');
    [email, username, password].forEach(clearFieldError);

    if (!email.value.trim()) {
      setFieldError(email, 'Escribe tu correo electrónico.');
      return false;
    }
    if (!EMAIL_PATTERN.test(email.value.trim())) {
      setFieldError(email, 'Escribe un correo electrónico válido.');
      return false;
    }
    if (signup && username.value.trim().length < 3) {
      setFieldError(username, 'El nombre de usuario debe tener al menos 3 caracteres.');
      return false;
    }
    if (password.value.length < 8) {
      setFieldError(password, 'La contraseña debe tener al menos 8 caracteres.');
      return false;
    }
    return true;
  }

  async function loadAccount(): Promise<void> {
    if (!client) return;
    const {
      data: { user: currentUser }
    } = await client.auth.getUser();
    if (!currentUser) {
      resetSignedOutState();
      return;
    }

    user = currentUser;
    showAccount();
    $('accountUserLabel').textContent = currentUser.email ?? '';
    notifyAccountSessionChange(currentUser.id);

    const { data: profileRow } = await client
      .from('profiles')
      .select('username')
      .eq('id', currentUser.id)
      .maybeSingle();

    profile = (profileRow as AccountProfile | null) ?? {};
    const metadataUsername =
      typeof currentUser.user_metadata?.username === 'string'
        ? currentUser.user_metadata.username
        : '';
    $('profileUsername').value = profile.username ?? metadataUsername;

    const countrySelect = document.getElementById('country') as HTMLSelectElement | null;
    $('walletCountry').value = countrySelect?.value ?? 'AR';
    wallet.updateWalletMethods();

    await Promise.all([
      wallet.loadWallet(),
      sections.loadOrders(),
      sections.loadNotices(),
      sections.loadGems(),
      sections.loadMissions(),
      admin.checkAccess(currentUser.id)
    ]);
  }

  async function refreshSession(): Promise<void> {
    if (!client) return;
    const {
      data: { session }
    } = await client.auth.getSession();
    if (session) await loadAccount();
    else showAuth();
  }

  async function init(): Promise<void> {
    if (!createClient) {
      setMessage('authStatus', 'No se pudo cargar el módulo de cuenta. Comprueba tu conexión.');
      return;
    }
    try {
      const response = await fetch('/.netlify/functions/public-config');
      const cfg = await readPublicConfigResponse(response);
      client = createClient(cfg.url, cfg.key);
      if (!authSubscriptionBound) {
        authSubscriptionBound = true;
        client.auth.onAuthStateChange((_event, session) => {
          if (!session) resetSignedOutState();
        });
      }
      const {
        data: { session }
      } = await client.auth.getSession();
      if (session) await loadAccount();
      else notifyAccountSessionChange(null);
    } catch (error) {
      setMessage(
        'authStatus',
        error instanceof Error ? error.message : 'No se pudo conectar con Supabase.'
      );
    }
  }

  panel.addEventListener('input', (event) => {
    if (event.target instanceof HTMLElement) clearFieldError(event.target);
  });
  panel.addEventListener('change', (event) => {
    if (event.target instanceof HTMLElement) clearFieldError(event.target);
  });

  $('accountOpen').addEventListener('click', (event) => {
    openPanel(panel, backdrop, event.currentTarget as HTMLButtonElement);
    if (client) void refreshSession();
  });
  $('accountClose').onclick = () => {
    wallet.stopWatchers();
    closePanel();
  };

  $('signupButton').onclick = async () => {
    if (!validateAuth(true)) return;
    if (!client) {
      setMessage('authStatus', 'Supabase aún no está conectado.');
      return;
    }
    $('authPassword').setAttribute('autocomplete', 'new-password');
    setMessage('authStatus', 'Creando cuenta…');
    const { data, error } = await client.auth.signUp({
      email: $('authEmail').value.trim(),
      password: $('authPassword').value,
      options: { data: { username: $('authUsername').value.trim() } }
    });
    if (error) {
      setMessage('authStatus', error.message);
      return;
    }
    if (data.session) await loadAccount();
    else {
      setMessage(
        'authStatus',
        'Cuenta creada. Revisa tu correo para confirmar el registro y luego inicia sesión.'
      );
    }
  };

  $('loginButton').onclick = async () => {
    if (!validateAuth()) return;
    if (!client) {
      setMessage('authStatus', 'Supabase aún no está conectado.');
      return;
    }
    $('authPassword').setAttribute('autocomplete', 'current-password');
    setMessage('authStatus', 'Iniciando sesión…');
    const { error } = await client.auth.signInWithPassword({
      email: $('authEmail').value.trim(),
      password: $('authPassword').value
    });
    if (error) {
      setMessage('authStatus', error.message);
      return;
    }
    await loadAccount();
  };

  $('logoutButton').onclick = async () => {
    wallet.stopWatchers();
    await client?.auth.signOut();
    resetSignedOutState();
    setMessage('authStatus', 'Has cerrado sesión.');
  };

  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.account-tabs [role="tab"]'));
  function activateTab(tab: HTMLButtonElement, focus = false): void {
    tabs.forEach((button) => {
      const selected = button === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      const panelId = button.getAttribute('aria-controls');
      const section = panelId ? document.getElementById(panelId) : null;
      if (section) section.hidden = !selected;
    });
    if (focus) tab.focus();
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => activateTab(tab));
    tab.addEventListener('keydown', (event) => {
      const index = tabs.indexOf(tab);
      let next: number;
      switch (event.key) {
        case 'ArrowRight':
          next = (index + 1) % tabs.length;
          break;
        case 'ArrowLeft':
          next = (index - 1 + tabs.length) % tabs.length;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = tabs.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      const nextTab = tabs[next];
      if (nextTab) activateTab(nextTab, true);
    });
  });

  $('saveProfileButton').onclick = async () => {
    if (!client || !user) return;
    const input = $('profileUsername');
    const username = input.value.trim();
    clearFieldError(input);
    if (username.length < 3) {
      setFieldError(input, 'El nombre debe tener al menos 3 caracteres.');
      return;
    }
    const { error } = await client
      .from('profiles')
      .upsert({ id: user.id, username, updated_at: new Date().toISOString() });
    setMessage('settingsStatus', error ? error.message : 'Nombre de usuario actualizado.');
    if (!error) $('accountUserLabel').textContent = `${username} · ${user.email ?? ''}`;
  };

  $('changeEmailButton').onclick = async () => {
    if (!client) return;
    const input = $('newEmail');
    const email = input.value.trim();
    clearFieldError(input);
    if (!email) {
      setFieldError(input, 'Escribe el nuevo correo electrónico.');
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setFieldError(input, 'Escribe un correo electrónico válido.');
      return;
    }
    const { error } = await client.auth.updateUser({ email });
    setMessage(
      'settingsStatus',
      error ? error.message : 'Te enviamos un correo para confirmar el cambio.'
    );
  };

  $('changePasswordButton').onclick = async () => {
    if (!client) return;
    const input = $('newPassword');
    const password = input.value;
    clearFieldError(input);
    if (password.length < 8) {
      setFieldError(input, 'La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    const { error } = await client.auth.updateUser({ password });
    setMessage('settingsStatus', error ? error.message : 'Contraseña actualizada correctamente.');
    if (!error) input.value = '';
  };

  registerAccountSessionBridge({
    getAccessToken: async () => {
      if (!client) return null;
      const {
        data: { session }
      } = await client.auth.getSession();
      return session?.access_token ?? null;
    },
    refreshAccountData: async () => {
      if (!client || !user) return;
      await Promise.all([wallet.loadWallet(), sections.loadOrders(), sections.loadNotices()]);
    },
    openAccountModal: (notice?: string) => {
      openPanel(panel, backdrop, $('accountOpen'));
      showAuth();
      if (notice) setMessage('authStatus', notice);
      $('authEmail').focus();
    }
  });

  void init();
})();
