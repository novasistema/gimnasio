import { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { ArrowRight, Dumbbell, Eye, IdCard, KeyRound, ShieldCheck } from 'lucide-react';
import { isAuthorizedAdminEmail, UNAUTHORIZED_ADMIN_MESSAGE } from '../lib/adminAuth';
import { auth, googleProvider } from '../lib/firebase';
import { normalizePin } from '../lib/formatters';
import { loadBrandingCache } from '../services/localGymService';
import { FIELD_PATTERNS } from '../types/gym';
import { GymLogo } from './GymLogo';

interface LoginScreenProps {
  onEnterMemberWithDniAndPin: (dni: string, pin: string) => Promise<string | null>;
  onEnterDemo: () => void;
  externalAdminError?: string | null;
  onClearExternalAdminError?: () => void;
}

export function LoginScreen({
  onEnterMemberWithDniAndPin,
  onEnterDemo,
  externalAdminError,
  onClearExternalAdminError,
}: LoginScreenProps) {
  const [branding] = useState(() => loadBrandingCache());
  const [dniInput, setDniInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [dniLoading, setDniLoading] = useState(false);
  const [dniError, setDniError] = useState<string | null>(null);

  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const displayedAdminError = adminError || externalAdminError || null;

  const handleDniSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dniInput.trim()) {
      setDniError('Ingresa tu DNI para consultar tu cuenta.');
      return;
    }
    const cleanPin = normalizePin(pinInput);
    if (!FIELD_PATTERNS.PIN.test(cleanPin)) {
      setDniError('Ingresa tu PIN de 4 dígitos (solicítalo en recepción si no lo recuerdas).');
      return;
    }
    setDniLoading(true);
    setDniError(null);
    try {
      const err = await onEnterMemberWithDniAndPin(dniInput, cleanPin);
      if (err) {
        setDniError(err);
      }
    } finally {
      setDniLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    onClearExternalAdminError?.();
    setAdminLoading(true);
    setAdminError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!isAuthorizedAdminEmail(cred.user?.email)) {
        await signOut(auth);
        setAdminError(UNAUTHORIZED_ADMIN_MESSAGE);
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        setAdminError(
          'Cerraste la ventana de Google antes de finalizar. Vuelve a intentarlo para acceder al panel en Firebase.',
        );
      } else if (msg.includes('popup-blocked')) {
        setAdminError(
          'Tu navegador bloqueó la ventana emergente de Google. Habilita las ventanas emergentes para este sitio e inténtalo nuevamente.',
        );
      } else if (msg.includes('network-request-failed')) {
        setAdminError('Sin conexión a internet. Verifica tu red para ingresar con Firebase.');
      } else {
        setAdminError(
          'No se pudo iniciar sesión con Google. Reintenta para conectar con tu base de datos en Firebase.',
        );
      }
    } finally {
      setAdminLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 bg-white border-b lg:border-b-0 lg:border-r border-slate-200">
        <div>
          <div className="flex items-center gap-2.5 text-slate-900">
            <GymLogo
              logoUrl={branding?.logoUrl}
              gymName={branding?.gymName}
              sizeClass="w-10 h-10 rounded-lg"
              iconClass="w-5 h-5"
            />
            <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
              {branding?.gymName || 'Forja Gym'}
            </span>
          </div>
        </div>

        <div className="max-w-md my-10 lg:my-0 space-y-8">
          <div>
            <p className="text-xs font-medium text-orange-700 mb-2">
              Portal de socios y administración en la nube
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight">
              Gestiona tu gimnasio o consulta tu cuota con DNI y PIN
            </h1>
          </div>

          {/* Member DNI + PIN Portal Entry */}
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 mb-1">
              <IdCard className="w-4 h-4 text-slate-800" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                Soy Socio · Ingresar con DNI y PIN
              </h2>
            </div>
            <p className="text-xs text-slate-600 mb-4">
              Revisa si tu mes está abonado, tu rutina asignada, los datos de pago y los avisos del gimnasio.
            </p>

            {dniError && (
              <div className="mb-3 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                {dniError}
              </div>
            )}

            <form onSubmit={handleDniSubmit} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-7">
                  <label className="sr-only" htmlFor="portal-dni">
                    DNI
                  </label>
                  <input
                    id="portal-dni"
                    type="text"
                    inputMode="numeric"
                    value={dniInput}
                    onChange={(e) => setDniInput(e.target.value)}
                    placeholder="Tu DNI (ej. 38451209)"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="sm:col-span-5 relative">
                  <label className="sr-only" htmlFor="portal-pin">
                    PIN de 4 dígitos
                  </label>
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="portal-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinInput}
                    onChange={(e) => setPinInput(normalizePin(e.target.value))}
                    placeholder="PIN (4 díg.)"
                    className="w-full pl-8 pr-3 py-2.5 text-sm font-mono tracking-widest bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={dniLoading}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{dniLoading ? 'Verificando...' : 'Ver mi cuenta'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          {/* Administrator Entry (Firebase Auth) */}
          <div className="pt-4 border-t border-slate-200">
            <h2 className="font-display text-sm font-semibold text-slate-900 mb-1">
              Acceso Administrador (Firebase)
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Solo las cuentas de administrador autorizadas pueden ingresar para gestionar socios, cuotas, rutinas y caja en tiempo real.
            </p>

            {displayedAdminError && (
              <div className="mb-3 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                {displayedAdminError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={adminLoading}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{adminLoading ? 'Conectando con Google...' : 'Entrar como Administrador con Google'}</span>
              </button>

              <button
                type="button"
                onClick={onEnterDemo}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Eye className="w-4 h-4 text-slate-600" />
                <span>Ver demo del panel</span>
              </button>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Todos los datos se almacenan en Firebase para acceso multi-dispositivo en tiempo real.
        </p>
      </div>

      <div className="lg:w-1/2 xl:w-[54%] relative min-h-[280px] lg:min-h-screen bg-slate-900 overflow-hidden">
        {!imgFailed ? (
          <img
            src="/src/assets/images/forja_gym_interior_1796852289172.jpg"
            alt="Sala de entrenamiento y musculación de Forja Gym"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-12">
            <Dumbbell className="w-16 h-16 text-slate-600" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent flex items-end p-8 sm:p-12">
          <div className="text-white max-w-md">
            <p className="text-xs font-mono text-slate-300 mb-1.5">
              Portal de socios · Cuenta corriente · Rutinas en la nube
            </p>
            <p className="font-display text-xl font-semibold leading-snug">
              Cada socio consulta su mes, paga su cuota y sigue su rutina desde el celular ingresando con su DNI y PIN.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
