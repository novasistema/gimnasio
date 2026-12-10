/**
 * Security validation specification tests for Forja Gym Firestore Rules.
 * Verifies payload shape, allowlist enforcement, and invariant checks matching firestore.rules.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  expected: 'PERMISSION_DENIED';
  authContext?: {
    uid: string | null;
    email?: string;
    emailVerified?: boolean;
  };
  collectionPath: string;
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  existingResource?: Record<string, unknown>;
  parentResource?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

const SAMPLE_PORTAL_HASH =
  'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Unauthenticated member create',
    expected: 'PERMISSION_DENIED',
    authContext: { uid: null },
    collectionPath: '/gyms/owner_1/members/mem_1',
    operation: 'create',
  },
  {
    id: 2,
    name: 'Unverified email gym creation',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: false,
    },
    collectionPath: '/gyms/owner_1',
    operation: 'create',
  },
  {
    id: 3,
    name: 'Cross-tenant member list scraping',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'attacker_2',
      email: 'attacker@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/members',
    operation: 'list',
  },
  {
    id: 4,
    name: 'OwnerId spoofing on member create',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/members/mem_1',
    operation: 'create',
    payload: { ownerId: 'attacker_2', fullName: 'Test' },
  },
  {
    id: 5,
    name: 'OwnerId mutation on member update',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/members/mem_1',
    operation: 'update',
    payload: { ownerId: 'attacker_2' },
  },
  {
    id: 6,
    name: 'Shadow ghost field injection',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/members/mem_1',
    operation: 'create',
    payload: { isAdmin: true, fullName: 'Shadow' },
  },
  {
    id: 7,
    name: 'Invalid document ID poisoning',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/members/invalid$id!',
    operation: 'create',
  },
  {
    id: 8,
    name: 'Zero or negative transaction amount',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/transactions/tx_1',
    operation: 'create',
    payload: { amount: -100 },
  },
  {
    id: 9,
    name: 'Forged client timestamp',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/transactions/tx_1',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 10,
    name: 'Malformed dateKey on attendance',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/attendance/att_1',
    operation: 'create',
    payload: { dateKey: '09-12-2026' },
  },
  {
    id: 11,
    name: 'Mutation of immutable financial transaction',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/transactions/tx_1',
    operation: 'update',
    payload: { amount: 1 },
  },
  {
    id: 12,
    name: 'Orphaned transaction referencing missing member',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/transactions/tx_1',
    operation: 'create',
    payload: { memberId: 'missing_member_id' },
  },
  {
    id: 13,
    name: 'Unauthorized Google account cannot create a gym workspace',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'unauthorized_user_uid',
      email: 'intruso@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/unauthorized_user_uid',
    operation: 'create',
    payload: {
      ownerId: 'unauthorized_user_uid',
      gymName: 'Gimnasio No Autorizado',
      ownerName: 'Intruso',
      ownerEmail: 'intruso@gmail.com',
      currencySymbol: '$',
    },
  },
  {
    id: 14,
    name: 'Unauthorized Google account cannot create a portalByDni document',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'unauthorized_user_uid',
      email: 'intruso@gmail.com',
      emailVerified: true,
    },
    collectionPath: `/portalByDni/${SAMPLE_PORTAL_HASH}`,
    operation: 'create',
    payload: {
      ownerId: 'unauthorized_user_uid',
      gymName: 'Gimnasio No Autorizado',
      memberName: 'Socio Falso',
      status: 'active',
    },
  },
  {
    id: 15,
    name: 'Unauthorized Google account cannot update an existing portalByDni document',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'unauthorized_user_uid',
      email: 'intruso@gmail.com',
      emailVerified: true,
    },
    collectionPath: `/portalByDni/${SAMPLE_PORTAL_HASH}`,
    operation: 'update',
    existingResource: { ownerId: 'owner_1' },
    payload: {
      ownerId: 'owner_1',
      balance: 99999,
    },
  },
  {
    id: 16,
    name: 'Authorized admin cannot update portalByDni owned by another UID',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'second_admin_uid',
      email: 'EMAIL_DEL_DUEÑO_DEL_GIMNASIO',
      emailVerified: true,
    },
    collectionPath: `/portalByDni/${SAMPLE_PORTAL_HASH}`,
    operation: 'update',
    existingResource: { ownerId: 'owner_1' },
    payload: {
      ownerId: 'owner_1',
      memberName: 'Alterado',
    },
  },
  {
    id: 17,
    name: 'Unauthorized Google account cannot create messages in portalByDni',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'unauthorized_user_uid',
      email: 'intruso@gmail.com',
      emailVerified: true,
    },
    collectionPath: `/portalByDni/${SAMPLE_PORTAL_HASH}/messages/msg_1`,
    operation: 'create',
    parentResource: { ownerId: 'owner_1' },
    payload: {
      ownerId: 'unauthorized_user_uid',
      targetPortalKey: SAMPLE_PORTAL_HASH,
      title: 'Phishing',
      body: 'Transferir a otra cuenta',
    },
  },
  {
    id: 18,
    name: 'Cannot create portalByDni message when parent doc ownerId != request.auth.uid',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'second_admin_uid',
      email: 'EMAIL_DEL_DUEÑO_DEL_GIMNASIO',
      emailVerified: true,
    },
    collectionPath: `/portalByDni/${SAMPLE_PORTAL_HASH}/messages/msg_1`,
    operation: 'create',
    parentResource: { ownerId: 'owner_1' },
    payload: {
      ownerId: 'second_admin_uid',
      targetPortalKey: SAMPLE_PORTAL_HASH,
      title: 'Aviso',
      body: 'No debería pasar porque el padre pertenece a owner_1',
    },
  },
  {
    id: 19,
    name: 'Routine creation rejects invalid second exercise even when first is valid',
    expected: 'PERMISSION_DENIED',
    authContext: {
      uid: 'owner_1',
      email: 'mauri24serassio@gmail.com',
      emailVerified: true,
    },
    collectionPath: '/gyms/owner_1/routines/rt_1',
    operation: 'create',
    payload: {
      ownerId: 'owner_1',
      title: 'Rutina con ejercicio 2 inválido',
      level: 'beginner',
      daysPerWeek: 3,
      exercises: [
        {
          id: 'ex1',
          dayLabel: 'Día 1',
          name: 'Sentadilla',
          sets: 3,
          reps: '12',
          restSeconds: 60,
          notes: '',
          mediaUrl: '',
        },
        {
          id: 'ex2',
          dayLabel: 'Día 1',
          name: 'Press inválido',
          sets: 0,
          reps: '10',
          restSeconds: 60,
          notes: '',
          mediaUrl: 'http://insecure.example.com/img.png',
        },
      ],
    },
  },
];
