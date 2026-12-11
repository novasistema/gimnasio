import { useMemo, useState } from 'react';
import {
  Check,
  Dumbbell,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  Plus,
  Save,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import {
  extractYouTubeVideoId,
  getExerciseMediaType,
  getRoutineLevelLabel,
  sanitizeHttpsUrl,
} from '../lib/formatters';
import {
  FIELD_LIMITS,
  type Member,
  type Routine,
  type RoutineExercise,
  type RoutineLevel,
} from '../types/gym';

interface RoutinesViewProps {
  routines: Routine[];
  members: Member[];
  onSaveRoutine: (input: {
    id?: string;
    title: string;
    goal: string;
    level: RoutineLevel;
    daysPerWeek: number;
    notes: string;
    exercises: RoutineExercise[];
  }) => Promise<string>;
  onDeleteRoutine: (routineId: string) => Promise<void>;
  onAssignRoutine: (routine: Routine | null, memberIds: string[]) => Promise<void>;
}

function makeEmptyExercise(dayLabel = 'Día 1'): RoutineExercise {
  return {
    id: `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    dayLabel,
    name: '',
    sets: 3,
    reps: '10-12',
    restSeconds: 60,
    notes: '',
    mediaUrl: '',
  };
}

export function RoutinesView({
  routines,
  members,
  onSaveRoutine,
  onDeleteRoutine,
  onAssignRoutine,
}: RoutinesViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [level, setLevel] = useState<RoutineLevel>('beginner');
  const [daysPerWeek, setDaysPerWeek] = useState('3');
  const [notes, setNotes] = useState('');
  const [exercises, setExercises] = useState<RoutineExercise[]>(() => [
    makeEmptyExercise('Día 1'),
  ]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  // Assignment modal state
  const [assignModalRoutine, setAssignModalRoutine] = useState<Routine | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [assigning, setAssigning] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const assignedCountByRoutine = useMemo(() => {
    const map = new Map<string, Member[]>();
    for (const m of members) {
      if (m.routineId) {
        const current = map.get(m.routineId) || [];
        current.push(m);
        map.set(m.routineId, current);
      }
    }
    return map;
  }, [members]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setGoal('');
    setLevel('beginner');
    setDaysPerWeek('3');
    setNotes('');
    setExercises([makeEmptyExercise('Día 1')]);
    setFormError(null);
  };

  const startEdit = (routine: Routine) => {
    setEditingId(routine.id);
    setTitle(routine.title);
    setGoal(routine.goal);
    setLevel(routine.level);
    setDaysPerWeek(String(routine.daysPerWeek));
    setNotes(routine.notes);
    setExercises(
      routine.exercises.length > 0
        ? routine.exercises.map((ex) => ({ ...ex }))
        : [makeEmptyExercise('Día 1')],
    );
    setFormError(null);
  };

  const applyTemplate = (preset: 'fullbody' | 'upperlower') => {
    setEditingId(null);
    setFormError(null);
    if (preset === 'fullbody') {
      setTitle('Full Body 3 Días');
      setGoal('Fuerza general y tonificación');
      setLevel('beginner');
      setDaysPerWeek('3');
      setNotes('Entrada en calor de 8 minutos antes de iniciar. Priorizar técnica sobre peso.');
      setExercises([
        { ...makeEmptyExercise('Día 1'), name: 'Sentadilla goblet', sets: 3, reps: '12', restSeconds: 75, notes: 'Espalda neutra.' },
        { ...makeEmptyExercise('Día 1'), name: 'Press de pecho con mancuernas', sets: 3, reps: '10-12', restSeconds: 75, notes: '' },
        { ...makeEmptyExercise('Día 1'), name: 'Remo en polea baja', sets: 3, reps: '12', restSeconds: 60, notes: '' },
        { ...makeEmptyExercise('Día 2'), name: 'Peso muerto rumano', sets: 3, reps: '10', restSeconds: 90, notes: '' },
        { ...makeEmptyExercise('Día 2'), name: 'Press militar sentado', sets: 3, reps: '10', restSeconds: 75, notes: '' },
        { ...makeEmptyExercise('Día 2'), name: 'Plancha abdominal', sets: 3, reps: '40 seg', restSeconds: 45, notes: '' },
      ]);
    } else {
      setTitle('Torso / Pierna 4 Días');
      setGoal('Hipertrofia y fuerza');
      setLevel('intermediate');
      setDaysPerWeek('4');
      setNotes('Trabajar a 1-2 repeticiones del fallo en ejercicios multiarticulares.');
      setExercises([
        { ...makeEmptyExercise('Día 1 · Torso'), name: 'Press plano con barra', sets: 4, reps: '8-10', restSeconds: 90, notes: '' },
        { ...makeEmptyExercise('Día 1 · Torso'), name: 'Jalón al pecho en polea', sets: 4, reps: '10-12', restSeconds: 75, notes: '' },
        { ...makeEmptyExercise('Día 1 · Torso'), name: 'Vuelos laterales', sets: 3, reps: '12-15', restSeconds: 60, notes: '' },
        { ...makeEmptyExercise('Día 2 · Pierna'), name: 'Sentadilla con barra', sets: 4, reps: '8', restSeconds: 120, notes: '' },
        { ...makeEmptyExercise('Día 2 · Pierna'), name: 'Prensa 45°', sets: 3, reps: '12', restSeconds: 90, notes: '' },
        { ...makeEmptyExercise('Día 2 · Pierna'), name: 'Curl femoral sentado', sets: 3, reps: '12-15', restSeconds: 60, notes: '' },
      ]);
    }
  };

  const handleExerciseChange = (
    index: number,
    field: keyof RoutineExercise,
    value: string | number,
  ) => {
    setExercises((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    );
  };

  const handleAddExercise = () => {
    if (exercises.length >= FIELD_LIMITS.ROUTINE_EXERCISES_MAX) return;
    const lastDay = exercises[exercises.length - 1]?.dayLabel || 'Día 1';
    setExercises((prev) => [...prev, makeEmptyExercise(lastDay)]);
  };

  const handleRemoveExercise = (index: number) => {
    if (exercises.length <= 1) return;
    setExercises((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validExercises = exercises.filter((ex) => ex.name.trim().length > 0);
    if (!title.trim()) {
      setFormError('Ingresa un nombre para la rutina.');
      return;
    }
    if (validExercises.length === 0) {
      setFormError('Agrega al menos un ejercicio con nombre.');
      return;
    }
    const invalidMedia = validExercises.find((ex) => {
      const raw = (ex.mediaUrl || '').trim();
      return raw.length > 0 && !raw.startsWith('https://');
    });
    if (invalidMedia) {
      setFormError(
        `El enlace multimedia de "${invalidMedia.name}" debe comenzar con https:// (YouTube o imagen).`,
      );
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await onSaveRoutine({
        id: editingId || undefined,
        title: title.trim(),
        goal: goal.trim(),
        level,
        daysPerWeek: Math.min(7, Math.max(1, Number(daysPerWeek) || 3)),
        notes: notes.trim(),
        exercises: validExercises.map((ex, i) => ({
          ...ex,
          id: ex.id || `ex_${i + 1}`,
          dayLabel: ex.dayLabel.trim() || 'Día 1',
          name: ex.name.trim(),
          sets: Math.min(30, Math.max(1, Number(ex.sets) || 3)),
          reps: ex.reps.trim() || '10-12',
          restSeconds: Math.min(600, Math.max(0, Number(ex.restSeconds) || 60)),
          notes: ex.notes.trim(),
          mediaUrl: sanitizeHttpsUrl(ex.mediaUrl, 300),
        })),
      });
      setSavedFeedback(editingId ? 'Rutina actualizada' : 'Rutina guardada');
      setTimeout(() => setSavedFeedback(null), 2500);
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar la rutina.');
    } finally {
      setSaving(false);
    }
  };

  const openAssignModal = (routine: Routine) => {
    setAssignModalRoutine(routine);
    const alreadyAssigned = members
      .filter((m) => m.routineId === routine.id)
      .map((m) => m.id);
    setSelectedMemberIds(alreadyAssigned);
    setMemberSearch('');
  };

  const toggleMemberSelection = (memberId: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  };

  const handleSaveAssignments = async () => {
    if (!assignModalRoutine) return;
    setAssigning(true);
    try {
      const previouslyAssigned = members
        .filter((m) => m.routineId === assignModalRoutine.id)
        .map((m) => m.id);
      const selectedSet = new Set(selectedMemberIds);
      const toRemove = previouslyAssigned.filter((id) => !selectedSet.has(id));

      if (selectedMemberIds.length > 0) {
        await onAssignRoutine(assignModalRoutine, selectedMemberIds);
      }
      if (toRemove.length > 0) {
        await onAssignRoutine(null, toRemove);
      }
      setAssignModalRoutine(null);
    } finally {
      setAssigning(false);
    }
  };

  const filteredModalMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) => m.fullName.toLowerCase().includes(q) || m.dni.toLowerCase().includes(q),
    );
  }, [members, memberSearch]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Routine Builder */}
      <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              {editingId ? 'Editar rutina de entrenamiento' : 'Cargar nueva rutina'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Arma rutinas por días y asígnalas a tus socios para que entrenen desde su módulo por DNI.
            </p>
          </div>
          {!editingId && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applyTemplate('fullbody')}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Plantilla Full Body
              </button>
              <button
                type="button"
                onClick={() => applyTemplate('upperlower')}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Plantilla Torso/Pierna
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {formError}
            </div>
          )}
          {savedFeedback && (
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 font-medium">
              {savedFeedback}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nombre de la rutina *
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Hipertrofia 4 Días"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Objetivo
              </label>
              <input
                type="text"
                maxLength={100}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Ej. Fuerza, descenso de peso, hipertrofia"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nivel</label>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as RoutineLevel)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
              >
                <option value="beginner">Inicial / Principiante</option>
                <option value="intermediate">Intermedio</option>
                <option value="advanced">Avanzado</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Días por semana
              </label>
              <input
                type="number"
                min={1}
                max={7}
                required
                value={daysPerWeek}
                onChange={(e) => setDaysPerWeek(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Indicaciones generales del profesor (opcional)
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. 10 minutos de movilidad antes de arrancar. Respetar descansos..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 resize-none"
            />
          </div>

          {/* Exercises Table/Rows */}
          <div className="pt-2">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Ejercicios ({exercises.length}/{FIELD_LIMITS.ROUTINE_EXERCISES_MAX})
              </h3>
              <button
                type="button"
                onClick={handleAddExercise}
                disabled={exercises.length >= FIELD_LIMITS.ROUTINE_EXERCISES_MAX}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar ejercicio
              </button>
            </div>

            <div className="space-y-3">
              {exercises.map((ex, idx) => {
                const rawMedia = (ex.mediaUrl || '').trim();
                const mediaInvalid = rawMedia.length > 0 && !rawMedia.startsWith('https://');
                const mediaType = getExerciseMediaType(rawMedia);
                const ytId = mediaType === 'youtube' ? extractYouTubeVideoId(rawMedia) : null;
                const ytSearchHref = `https://www.youtube.com/results?search_query=${encodeURIComponent(
                  `${ex.name.trim() || 'ejercicio gimnasio'} tecnica correcta`,
                )}`;

                return (
                  <div
                    key={ex.id}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Día / Bloque
                        </label>
                        <input
                          type="text"
                          maxLength={40}
                          value={ex.dayLabel}
                          onChange={(e) => handleExerciseChange(idx, 'dayLabel', e.target.value)}
                          placeholder="Día 1"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-6">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Ejercicio *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={100}
                          value={ex.name}
                          onChange={(e) => handleExerciseChange(idx, 'name', e.target.value)}
                          placeholder="Ej. Sentadilla con barra"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-3 flex items-end justify-end">
                        {exercises.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveExercise(idx)}
                            aria-label="Quitar ejercicio"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Quitar
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Series
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={ex.sets}
                          onChange={(e) =>
                            handleExerciseChange(idx, 'sets', Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Reps / Tiempo
                        </label>
                        <input
                          type="text"
                          maxLength={30}
                          value={ex.reps}
                          onChange={(e) => handleExerciseChange(idx, 'reps', e.target.value)}
                          placeholder="10-12"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Descanso (seg)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={600}
                          value={ex.restSeconds}
                          onChange={(e) =>
                            handleExerciseChange(
                              idx,
                              'restSeconds',
                              Math.max(0, Number(e.target.value) || 0),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-4">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Nota técnica
                        </label>
                        <input
                          type="text"
                          maxLength={200}
                          value={ex.notes}
                          onChange={(e) => handleExerciseChange(idx, 'notes', e.target.value)}
                          placeholder="Opcional..."
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                        />
                      </div>
                    </div>

                    {/* Exercise Demonstration Media (YouTube Video or Image URL) */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <label className="text-[11px] font-medium text-slate-600">
                          Imagen o video de YouTube (opcional)
                        </label>
                        <a
                          href={ytSearchHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 hover:text-orange-800"
                        >
                          <Youtube className="w-3.5 h-3.5" />
                          Buscar en YouTube
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          maxLength={300}
                          value={ex.mediaUrl || ''}
                          onChange={(e) => handleExerciseChange(idx, 'mediaUrl', e.target.value)}
                          placeholder="https://youtube.com/watch?v=... o URL de imagen (https://...)"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                        />
                        {rawMedia && (
                          <button
                            type="button"
                            onClick={() => handleExerciseChange(idx, 'mediaUrl', '')}
                            className="px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded-md cursor-pointer shrink-0"
                          >
                            Limpiar
                          </button>
                        )}
                      </div>

                      {mediaInvalid && (
                        <p className="text-[11px] text-red-700 mt-1">
                          El enlace debe comenzar con https:// (YouTube o imagen).
                        </p>
                      )}

                      {!mediaInvalid && mediaType === 'youtube' && ytId && (
                        <div className="mt-2 flex items-center gap-3 p-2 rounded-md bg-white border border-slate-200">
                          <img
                            src={`https://img.youtube.com/vi/${ytId}/mqdefault.jpg`}
                            alt={`Vista previa de ${ex.name || 'ejercicio'}`}
                            referrerPolicy="no-referrer"
                            className="w-20 h-12 object-cover rounded shrink-0 bg-slate-900"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-slate-900 flex items-center gap-1">
                              <Youtube className="w-3.5 h-3.5 text-red-600 shrink-0" />
                              Video de YouTube vinculado
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              El socio podrá reproducirlo directo desde su rutina.
                            </p>
                          </div>
                        </div>
                      )}

                      {!mediaInvalid && mediaType === 'image' && (
                        <div className="mt-2 flex items-center gap-3 p-2 rounded-md bg-white border border-slate-200">
                          <img
                            src={rawMedia}
                            alt={`Vista previa de ${ex.name || 'ejercicio'}`}
                            referrerPolicy="no-referrer"
                            className="w-20 h-12 object-cover rounded shrink-0 bg-slate-100"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-slate-900 flex items-center gap-1">
                              <ImageIcon className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                              Imagen demostrativa vinculada
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              Visible en el portal del socio junto a este ejercicio.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Guardando...' : editingId ? 'Actualizar rutina' : 'Guardar rutina'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar edición
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Saved Routines & Assignment */}
      <div className="xl:col-span-5 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Rutinas cargadas ({routines.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Asigna cualquier rutina a uno o varios socios para habilitarla en su portal.
            </p>
          </div>

          {routines.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Todavía no cargaste rutinas. Usa el editor o carga una plantilla rápida para empezar.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {routines.map((routine) => {
                const assignedMembers = assignedCountByRoutine.get(routine.id) || [];
                const uniqueDays = Array.from(
                  new Set(routine.exercises.map((ex) => ex.dayLabel)),
                ).length;
                const mediaCount = routine.exercises.filter(
                  (ex) => getExerciseMediaType(ex.mediaUrl) !== 'none',
                ).length;

                return (
                  <div key={routine.id} className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Dumbbell className="w-4 h-4 text-orange-600 shrink-0" />
                          <h4 className="font-semibold text-slate-900 truncate">{routine.title}</h4>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          {getRoutineLevelLabel(routine.level)}
                          {' · '}
                          <span className="font-mono tabular-nums">{routine.daysPerWeek}x semana</span>
                          {' · '}
                          <span className="font-mono tabular-nums">
                            {routine.exercises.length} ejercicios ({uniqueDays}{' '}
                            {uniqueDays === 1 ? 'bloque' : 'bloques'})
                          </span>
                          {mediaCount > 0 && (
                            <>
                              {' · '}
                              <span className="font-mono tabular-nums text-slate-700">
                                {mediaCount} con video/img
                              </span>
                            </>
                          )}
                        </p>
                        {routine.goal && (
                          <p className="text-xs text-slate-600 mt-1">Objetivo: {routine.goal}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-mono tabular-nums">{assignedMembers.length}</span>{' '}
                        {assignedMembers.length === 1 ? 'socio asignado' : 'socios asignados'}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openAssignModal(routine)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Asignar socios
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(routine)}
                          aria-label="Editar rutina"
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {confirmDeleteId === routine.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteRoutine(routine.id);
                                setConfirmDeleteId(null);
                                if (editingId === routine.id) resetForm();
                              }}
                              className="px-2 py-1 text-xs font-semibold text-white bg-red-700 rounded cursor-pointer"
                            >
                              Borrar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(routine.id)}
                            aria-label="Eliminar rutina"
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Assign Routine to Members Modal */}
      {assignModalRoutine && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Asignar rutina: {assignModalRoutine.title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Marca los socios que usarán esta rutina desde su portal con DNI.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignModalRoutine(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Buscar socio por nombre o DNI..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredModalMembers.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No hay socios disponibles para asignar.
                </div>
              ) : (
                filteredModalMembers.map((member) => {
                  const checked = selectedMemberIds.includes(member.id);
                  const hasOtherRoutine =
                    member.routineId && member.routineId !== assignModalRoutine.id;
                  return (
                    <label
                      key={member.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMemberSelection(member.id)}
                          className="w-4 h-4 rounded border-slate-300 accent-slate-900"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {member.fullName}
                          </p>
                          <p className="text-xs text-slate-500 font-mono tabular-nums">
                            {member.dni ? `DNI ${member.dni}` : 'Sin DNI cargado'}
                          </p>
                        </div>
                      </div>
                      {hasOtherRoutine && !checked && (
                        <span className="text-[11px] text-amber-700 shrink-0 truncate max-w-[140px]">
                          Tiene: {member.routineTitle}
                        </span>
                      )}
                      {checked && <Check className="w-4 h-4 text-emerald-700 shrink-0" />}
                    </label>
                  );
                })
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-600 font-mono tabular-nums">
                {selectedMemberIds.length} seleccionados
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAssignModalRoutine(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={assigning}
                  onClick={handleSaveAssignments}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {assigning ? 'Guardando...' : 'Guardar asignación'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
