import { appRouteSpecs } from '@/app/migration-routes'
import {
  evaluateRouteAccess,
  hasCorpCapabilityPermission,
  hasRouteRolePermission,
} from '@/app/route-access'

const session = {
  isLoggedIn: true,
  roles: ['user'],
  corpCapabilities: ['menu.dashboard'],
  isCurrentlyNewbro: false,
  isMentorMenteeEligible: false,
}

describe('hasRouteRolePermission', () => {
  test('allows routes without roles and matches any required role', () => {
    expect(hasRouteRolePermission(['user'], [])).toBe(true)
    expect(hasRouteRolePermission(['user', 'admin'], ['admin'])).toBe(true)
    expect(hasRouteRolePermission(['user'], ['admin'])).toBe(false)
  })
})

describe('route access evaluation', () => {
  test('corporation ledger requires both an administrator role and system management capability', () => {
    const route = appRouteSpecs.find((item) => item.path === 'system/corporation-ledger')
    expect(route?.pageType).toBe('system-corporation-ledger')
    expect(route?.meta).toBeDefined()
    expect(
      evaluateRouteAccess(route!.meta!, {
        ...session,
        roles: ['admin'],
        corpCapabilities: ['system.manage'],
      })
    ).toBe('allow')
    expect(
      evaluateRouteAccess(route!.meta!, { ...session, roles: ['admin'], corpCapabilities: [] })
    ).toBe('forbidden')
    expect(
      evaluateRouteAccess(route!.meta!, {
        ...session,
        roles: ['user'],
        corpCapabilities: ['system.manage'],
      })
    ).toBe('forbidden')
  })
  test('separates authentication, role, capability, and eligibility decisions', () => {
    expect(evaluateRouteAccess({ jwt: true }, { ...session, isLoggedIn: false })).toBe('login')
    expect(evaluateRouteAccess({ login: true }, { ...session, roles: ['guest'] })).toBe('forbidden')
    expect(evaluateRouteAccess({ login: true }, { ...session, roles: ['recruiter'] })).toBe(
      'forbidden'
    )
    expect(evaluateRouteAccess({ roles: ['admin'] }, session)).toBe('forbidden')
    expect(
      evaluateRouteAccess({ corpCapabilitiesAll: ['menu.dashboard', 'dashboard.manage'] }, session)
    ).toBe('forbidden')
    expect(evaluateRouteAccess({ requiresNewbro: true }, session)).toBe('forbidden')
    expect(
      evaluateRouteAccess(
        { requiresMentorMenteeEligibility: true },
        { ...session, isMentorMenteeEligible: true }
      )
    ).toBe('allow')
  })

  test('supports capability AND/OR semantics and super-admin bypass', () => {
    expect(
      hasCorpCapabilityPermission(['user'], ['a', 'b'], {
        corpCapabilitiesAll: ['a', 'b'],
        corpCapabilitiesAny: ['b', 'c'],
      })
    ).toBe(true)
    expect(
      hasCorpCapabilityPermission(['user'], ['a'], {
        corpCapabilitiesAny: ['b', 'c'],
      })
    ).toBe(false)
    expect(
      hasCorpCapabilityPermission(['super_admin'], [], {
        corpCapabilitiesAll: ['missing'],
      })
    ).toBe(true)
  })

  test('keeps representative route declarations aligned with enforced capabilities', () => {
    const cases = [
      [
        'dashboard/npc-kills',
        ['admin'],
        ['menu.dashboard', 'dashboard.npc_kills.corp', 'info.npc_kills.corp'],
      ],
      ['dashboard/skill-readiness', ['admin'], ['menu.dashboard']],
      ['info/wallet', ['user'], ['menu.info', 'info.wallet.read']],
      ['operation/fleet-configs', ['user'], ['menu.operation']],
      ['skill-planning/skill-plans', ['user'], ['menu.skill_planning']],
      ['welfare/approval', ['welfare'], ['welfare.approval']],
      ['shop/manage', ['admin'], ['menu.shop', 'shop.manage', 'shop.admin.product.manage']],
      ['ticket/management', ['admin'], ['menu.ticket', 'ticket.manage', 'ticket.admin.read']],
      ['ticket/categories', ['admin'], ['menu.ticket', 'ticket.manage', 'ticket.admin.read']],
      ['system/pap', ['admin'], ['system.manage']],
    ] as const

    for (const [path, roles, capabilities] of cases) {
      const route = appRouteSpecs.find((item) => item.path === path)
      expect(route).toBeDefined()
      expect(hasCorpCapabilityPermission([...roles], [...capabilities], route?.meta ?? {})).toBe(
        true
      )
    }

    const readinessRoute = appRouteSpecs.find((item) => item.path === 'dashboard/skill-readiness')
    expect(readinessRoute?.meta?.roles).toEqual(['super_admin', 'admin'])
    expect(readinessRoute?.meta?.corpCapabilitiesAny).toEqual(['menu.dashboard'])
  })

  test('routes webhook settings to its system page', () => {
    expect(appRouteSpecs.find(({ path }) => path === 'system/webhook')?.pageType).toBe(
      'system-webhook'
    )
  })

  test('QQ Official console requires a logged-in super administrator', () => {
    const route = appRouteSpecs.find((item) => item.path === 'system/qq-official')
    const superAdmin = { ...session, roles: ['super_admin'], corpCapabilities: [] }
    expect(route?.pageType).toBe('system-qq-official')
    expect(route?.meta?.corpCapabilitiesAny).toEqual(['system.manage'])
    expect(evaluateRouteAccess(route?.meta, superAdmin)).toBe('allow')
    expect(evaluateRouteAccess(route?.meta, { ...superAdmin, isLoggedIn: false })).toBe('login')
    expect(
      evaluateRouteAccess(route?.meta, {
        ...session,
        roles: ['admin'],
        corpCapabilities: ['system.manage'],
      })
    ).toBe('forbidden')
  })

  test('keeps ticket category reads separate from category mutations', () => {
    const route = appRouteSpecs.find((item) => item.path === 'ticket/categories')
    expect(route?.meta?.corpCapabilitiesAll).toEqual([
      'menu.ticket',
      'ticket.manage',
      'ticket.admin.read',
    ])
    expect(route?.meta?.corpCapabilitiesAll).not.toContain('ticket.admin.manage')
  })

  test('keeps auto-role access role-only because the backend enforces its role boundary', () => {
    const route = appRouteSpecs.find((item) => item.path === 'system/auto-role')
    expect(route?.meta?.roles).toEqual(['super_admin'])
    expect(route?.meta?.corpCapabilitiesAll).toBeUndefined()
    expect(route?.meta?.corpCapabilitiesAny).toBeUndefined()
  })

  test('requires a real captain role and restricts refund review and settings to administrators', () => {
    const captain = appRouteSpecs.find((item) => item.path === 'newbro/captain')
    expect(hasRouteRolePermission(['super_admin'], captain?.meta?.roles)).toBe(false)
    expect(hasRouteRolePermission(['captain'], captain?.meta?.roles)).toBe(true)
    for (const path of ['newbro/manage', 'system/newbro-settings']) {
      const route = appRouteSpecs.find((item) => item.path === path)
      expect(hasRouteRolePermission(['captain'], route?.meta?.roles)).toBe(false)
      expect(hasRouteRolePermission(['admin'], route?.meta?.roles)).toBe(true)
    }
    const mentor = appRouteSpecs.find((item) => item.path === 'newbro/mentor')
    expect(hasRouteRolePermission(['super_admin'], mentor?.meta?.roles)).toBe(true)
  })
})
