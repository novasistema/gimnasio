import { useMemo, useState } from 'react';
import { Bell, Send, Trash2 } from 'lucide-react';
import {
  formatCurrency,
  formatShortDate,
  getMessagePriorityLabel,
  normalizeDni,
  normalizePin,
} from '../lib/formatters';
import {
  FIELD_PATTERNS,
  type GymMessage,
  type Member,
  type MessagePriority,
  type MessageTargetMode,
} from '../types/gym';

interface MessagesViewProps {
  members: Member[];
  messages: GymMessage[];
  currencySymbol: string;
  initialTargetMemberId?: string;
  onSendMessage: (input: {
    targetMode: MessageTargetMode;
    targetMember?: Member | null;
    title: string;
    body: string;
    priority: MessagePriority;
  }) => Promise<number>;
  onDeleteMessage: (messageId: string) => Promise<void>;
}

export function MessagesView({
  members,
  messages,
  currencySymbol,
  initialTargetMemberId,
  onSendMessage,
  onDeleteMessage,
}: MessagesViewProps) {
  const [targetMode, setTargetMode] = useState<MessageTargetMode>(
    initialTargetMemberId ? 'single' : 'all',
  );
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    initialTargetMemberId || members[0]?.id || '',
  );
  const [priority, setPriority] = useState<MessagePriority>('info');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) || null,
    [members, selectedMemberId],
  );

  const isPortalEligible = (m: Member) =>
    normalizeDni(m.dni).length > 0 && FIELD_PATTERNS.PIN.test(normalizePin(m.portalPin));

  const eligibleRecipientsCount = useMemo(() => {
    if (targetMode === 'single') {
      return selectedMember && isPortalEligible(selectedMember) ? 1 : 0;
    }
    if (targetMode === 'debtors') {
      return members.filter(
        (m) => (m.balance < 0 || m.status === 'expired') && isPortalEligible(m),
      ).length;
    }
    return members.filter((m) => isPortalEligible(m)).length;
  }, [targetMode, selectedMember, members]);

  const applyTemplate = (kind: 'payment' | 'schedule' | 'welcome') => {
    if (kind === 'payment') {
      setPriority('payment_reminder');
      setTitle('Recordatorio de cuota mensual');
      setBody(
        'Hola! Te recordamos que tu cuota presenta saldo pendiente o vencimiento próximo. Puedes acercarte por recepción para regularizarla y mantener tu acceso activo.',
      );
    } else if (kind === 'schedule') {
      setPriority('info');
      setTitle('Aviso de horario especial');
      setBody(
        'Informamos a todos nuestros socios que este feriado el gimnasio abrirá en horario reducido de 09:00 a 14:00 hs.',
      );
    } else {
      setPriority('urgent');
      setTitle('Comunicado importante del gimnasio');
      setBody(
        'Te pedimos revisar los avisos vigentes en recepción. Ante cualquier duda sobre tu plan o clases incluidas, consúltanos directamente.',
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      setFeedback({ type: 'error', text: 'Completa el asunto y el contenido del mensaje.' });
      return;
    }
    if (targetMode === 'single' && !selectedMember) {
      setFeedback({ type: 'error', text: 'Selecciona un socio destinatario.' });
      return;
    }
    if (eligibleRecipientsCount === 0) {
      setFeedback({
        type: 'error',
        text: 'Los destinatarios seleccionados necesitan tener DNI y PIN de 4 dígitos cargados para recibir notificaciones en su portal.',
      });
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const sent = await onSendMessage({
        targetMode,
        targetMember: selectedMember,
        title: title.trim(),
        body: body.trim(),
        priority,
      });
      setTitle('');
      setBody('');
      setFeedback({
        type: 'ok',
        text: `Mensaje enviado con notificación a ${sent} ${sent === 1 ? 'socio' : 'socios'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo enviar el mensaje.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Compose Message */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 h-fit">
        <div className="flex items-center gap-2 mb-1">
          <Bell className="w-4 h-4 text-orange-700" />
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Enviar aviso o notificación
          </h2>
        </div>
        <p className="text-xs text-slate-500 mb-5">
          Los socios verán el mensaje y recibirán la notificación apenas ingresen con su DNI y PIN.
        </p>

        <div className="flex flex-wrap gap-2 mb-4">
          <button
            type="button"
            onClick={() => applyTemplate('payment')}
            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
          >
            Plantilla: Cuota pendiente
          </button>
          <button
            type="button"
            onClick={() => applyTemplate('schedule')}
            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
          >
            Plantilla: Horario feriado
          </button>
          <button
            type="button"
            onClick={() => applyTemplate('welcome')}
            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
          >
            Plantilla: Aviso urgente
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                feedback.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Destinatarios
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'debtors', label: 'Con deuda' },
                  { id: 'single', label: 'Un socio' },
                ] as { id: MessageTargetMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTargetMode(opt.id)}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    targetMode === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {targetMode === 'single' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Seleccionar socio
              </label>
              <select
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
              >
                <option value="">Elegir socio...</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} {m.dni ? `(DNI ${m.dni})` : '(Sin DNI)'}
                    {m.balance < 0
                      ? ` · Debe ${formatCurrency(Math.abs(m.balance), currencySymbol)}`
                      : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tipo de notificación
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as MessagePriority)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="info">Aviso general</option>
              <option value="payment_reminder">Recordatorio de pago</option>
              <option value="urgent">Urgente</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Asunto *</label>
            <input
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Renovación de cuota o aviso importante"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Mensaje *</label>
            <textarea
              rows={4}
              required
              maxLength={600}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Escribe el comunicado que recibirá el socio..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 resize-none"
            />
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <span>
              Alcance con DNI y PIN habilitado:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {eligibleRecipientsCount}
              </strong>
            </span>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Enviando...' : 'Enviar mensaje'}
            </button>
          </div>
        </form>
      </div>

      {/* Outbox History */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden h-fit">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Mensajes enviados ({messages.length})
          </h3>
          <p className="text-xs text-slate-500">
            Historial de comunicados emitidos desde administración.
          </p>
        </div>

        {messages.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            Aún no enviaste mensajes a los socios.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {messages.map((msg) => (
              <div key={msg.id} className="p-5 flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                    <span className="font-mono tabular-nums">
                      {formatShortDate(msg.dateKey)} · {msg.timeStr}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-medium ${
                        msg.priority === 'urgent'
                          ? 'text-red-700'
                          : msg.priority === 'payment_reminder'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {getMessagePriorityLabel(msg.priority)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Para: {msg.targetLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {msg.recipientCount} {msg.recipientCount === 1 ? 'destinatario' : 'destinatarios'}
                    </span>
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900">{msg.title}</h4>
                  <p className="text-sm text-slate-600 mt-1 whitespace-pre-line">{msg.body}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteMessage(msg.id)}
                  aria-label="Eliminar del historial"
                  className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
