const crypto = require('crypto');
const {
  FIREBASE_PROJECT_ID,
  httpsJsonRequest,
  toFirestoreValue,
  readCloudDoc,
  writeCloudDoc,
  listCloudDocs,
  deleteCloudDoc,
} = require('./_firestore.cjs');

const FIREBASE_API_KEY =
  process.env.VITE_FIREBASE_API_KEY ||
  process.env.FIREBASE_API_KEY ||
  'AIzaSyD4F3O_YKM3xA4TAdExAmGWUeamdJGlnUQ';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Trace-Id',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Content-Type': 'application/json',
};

const COMPROMISED_PASSWORDS = new Set([
  'AdminOwner@2026',
  'Password@123',
  'admin123',
  'photo123',
  'sales123',
  'edit123',
  'murali123',
  'yesu123',
]);

function hashPasswordNode(password) {
  const trimmed = String(password || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('sha256$trufocus_v1$')) return trimmed;
  const salted = `trufocus_crm_auth_salt_2026:${trimmed}`;
  const hex = crypto.createHash('sha256').update(salted, 'utf8').digest('hex');
  return `sha256$trufocus_v1$${hex}`;
}

function generateCryptoTempPassword() {
  return (
    'Tf!' +
    crypto.randomBytes(6).toString('base64').replace(/[^a-zA-Z0-9]/g, 'A') +
    '9#aZ'
  );
}

async function writeProfileDoc(docId, profileRecord) {
  await writeCloudDoc('profiles', docId, profileRecord);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/profiles/${encodeURIComponent(
      docId
    )}`;
    const fields = {
      id: toFirestoreValue(docId),
      data: toFirestoreValue(profileRecord),
      updated_at: toFirestoreValue(new Date().toISOString()),
    };
    for (const [k, v] of Object.entries(profileRecord)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    await httpsJsonRequest(url, 'PATCH', { fields });
  } catch {}
  return true;
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  const traceId =
    (event.headers && (event.headers['x-trace-id'] || event.headers['X-Trace-Id'])) ||
    `TRC-${Date.now()}`;

  try {
    if (event.httpMethod === 'GET') {
      const [userAccounts, teamMembers, workRolesDoc] = await Promise.all([
        listCloudDocs('user_accounts'),
        listCloudDocs('team_members'),
        readCloudDoc('employee_work_roles', 'main'),
      ]);

      const mergedMap = new Map();
      for (const item of [...teamMembers, ...userAccounts]) {
        if (!item || typeof item !== 'object') continue;
        const key = item.id || item.employee_id || item.email;
        if (key && key !== 'main') {
          mergedMap.set(key, { ...(mergedMap.get(key) || {}), ...item });
        }
      }

      return {
        statusCode: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          trace_id: traceId,
          employees: Array.from(mergedMap.values()),
          work_roles: workRolesDoc || {},
        }),
      };
    }

    if (event.httpMethod === 'DELETE') {
      const params = event.queryStringParameters || {};
      const targetId = params.id;
      if (!targetId || targetId === 'OWNER-001' || targetId === 'EMP-1005' || targetId === 'EMP-1006') {
        return {
          statusCode: 400,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            trace_id: traceId,
            error_code: 'PROTECTED_OR_MISSING_ID',
            message: 'Cannot delete protected or missing employee ID.',
          }),
        };
      }
      await Promise.all([
        deleteCloudDoc('user_accounts', targetId),
        deleteCloudDoc('team_members', targetId),
        deleteCloudDoc('profiles', targetId),
      ]);
      return {
        statusCode: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, trace_id: traceId, deleted_id: targetId }),
      };
    }

    if (event.httpMethod !== 'POST' && event.httpMethod !== 'PUT') {
      return {
        statusCode: 405,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: false, error: 'Method not allowed' }),
      };
    }

    const body = JSON.parse(event.body || '{}');
    const queryAction = (event.queryStringParameters && event.queryStringParameters.action) || body.action || '';

    if (queryAction === 'verify-login') {
      const loginEmail = (body.email || '').trim().toLowerCase();
      const loginPassword = String(body.password || '').trim();
      const [uDocs, tDocs] = await Promise.all([
        listCloudDocs('user_accounts'),
        listCloudDocs('team_members'),
      ]);
      const allAccounts = [...tDocs, ...uDocs].filter((a) => a && typeof a === 'object');
      const matched = allAccounts.find(
        (a) =>
          (a.email || '').trim().toLowerCase() === loginEmail ||
          (a.username || '').trim().toLowerCase() === loginEmail
      );
      if (!matched) {
        return {
          statusCode: 401,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            authenticated: false,
            error: 'Invalid email or password.',
          }),
        };
      }
      if (matched.login_enabled === false || matched.login_method === 'offline') {
        return {
          statusCode: 403,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            authenticated: false,
            error: 'Dashboard login is disabled for this offline team member.',
          }),
        };
      }
      const computedHash = hashPasswordNode(loginPassword);
      // These passwords were hard-coded in the public website code, so they
      // are treated as compromised and never accepted, even if still stored.
      const isCompromisedPassword = COMPROMISED_PASSWORDS.has(loginPassword);
      const isMatch =
        !isCompromisedPassword &&
        (matched.password_hash === computedHash ||
          matched.password_hash === loginPassword ||
          matched.plain_temp_password === loginPassword);

      if (!isMatch) {
        return {
          statusCode: 401,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            authenticated: false,
            error: 'Invalid email or password.',
          }),
        };
      }

      return {
        statusCode: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          authenticated: true,
          auth_user_id: matched.auth_user_id || matched.id,
          employee: { ...matched, password_hash: undefined, plain_temp_password: undefined },
        }),
      };
    }

    if (queryAction === 'check-access') {
      const targetEmail = (body.email || '').trim().toLowerCase();
      const targetId = body.employeeId || body.userId || '';
      const mod = body.module || 'dashboard';
      const act = body.action || 'view';

      if (targetEmail === 'owner@trufocusphotos.com' || targetId === 'OWNER-001' || targetId === 'usr_master_admin') {
        return {
          statusCode: 200,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: true,
            allowed: true,
            data_scope: 'all_records',
            workspace_type: 'crm_operations',
          }),
        };
      }

      const [uDocs, tDocs] = await Promise.all([
        listCloudDocs('user_accounts'),
        listCloudDocs('team_members'),
      ]);
      const allAccounts = [...tDocs, ...uDocs].filter((a) => a && typeof a === 'object');
      const emp = allAccounts.find(
        (a) =>
          (targetId && (a.id === targetId || a.employee_id === targetId)) ||
          (targetEmail && (a.email || '').trim().toLowerCase() === targetEmail)
      );

      if (!emp) {
        return {
          statusCode: 404,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            allowed: false,
            reason: 'EMPLOYEE_NOT_FOUND',
          }),
        };
      }

      if (emp.account_status === 'inactive' || emp.login_enabled === false) {
        return {
          statusCode: 403,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: true,
            allowed: false,
            reason: 'ACCOUNT_DISABLED_OR_OFFLINE',
          }),
        };
      }

      if (emp.workspace_type === 'production_crew' && emp.login_method === 'crew_portal') {
        return {
          statusCode: 403,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: true,
            allowed: false,
            reason: 'PRODUCTION_CREW_PORTAL_ONLY',
          }),
        };
      }

      const modEnabled =
        emp.module_access && typeof emp.module_access[mod] === 'boolean'
          ? emp.module_access[mod]
          : Boolean(emp.action_permissions?.[mod]?.view);

      const actAllowed =
        modEnabled &&
        (emp.action_permissions?.[mod]
          ? Boolean(
              emp.action_permissions[mod][act] ??
                (act === 'export' ? emp.action_permissions[mod].export_share : false)
            )
          : act === 'view');

      const dataScope =
        emp.module_data_scopes?.[mod] ||
        emp.action_permissions?.[mod]?.data_scope ||
        emp.data_visibility_scope ||
        'assigned_records';

      return {
        statusCode: actAllowed ? 200 : 403,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          allowed: actAllowed,
          module: mod,
          action: act,
          data_scope: dataScope,
          workspace_type: emp.workspace_type || 'crm_operations',
          reason: actAllowed ? 'PERMITTED' : 'INSUFFICIENT_MODULE_OR_ACTION_PERMISSION',
        }),
      };
    }

    if (event.httpMethod === 'PUT' || queryAction === 'update-employee') {
      const targetId = body.employeeId || body.updates?.id;
      const updates = body.updates || {};
      const actor = body.actor || 'Administrator';
      const actorRole = (body.actorRole || 'owner').toLowerCase();

      if (
        actorRole !== 'owner' &&
        actorRole !== 'administrator' &&
        actorRole !== 'admin' &&
        (updates.module_access || updates.action_permissions || updates.workspace_role)
      ) {
        return {
          statusCode: 403,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            trace_id: traceId,
            error_code: 'PERMISSION_ESCALATION_BLOCKED',
            message: 'Employees cannot modify their own roles or permissions.',
          }),
        };
      }

      if (!targetId) {
        return {
          statusCode: 400,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            trace_id: traceId,
            error_code: 'MISSING_EMPLOYEE_ID',
            message: 'employeeId is required for update.',
          }),
        };
      }

      const existingDoc =
        (await readCloudDoc('user_accounts', targetId)) ||
        (await readCloudDoc('team_members', targetId)) ||
        {};
      const merged = {
        ...existingDoc,
        ...updates,
        id: targetId,
        password_hash: updates.password_hash || existingDoc.password_hash || '',
        updated_at: new Date().toISOString(),
      };

      await Promise.all([
        writeCloudDoc('user_accounts', targetId, merged),
        writeCloudDoc('team_members', targetId, merged),
        writeProfileDoc(targetId, {
          id: targetId,
          email: merged.email,
          full_name: merged.employee_name || merged.full_name,
          role: merged.system_role || 'staff',
          workspace_role: merged.workspace_role,
          workspace_type: merged.workspace_type || 'crm_operations',
          module_access: merged.module_access || {},
          action_permissions: merged.action_permissions || {},
          data_visibility_scope: merged.data_visibility_scope || 'assigned_records',
          is_active: merged.account_status !== 'inactive',
          updated_at: merged.updated_at,
        }),
      ]);

      return {
        statusCode: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          trace_id: traceId,
          employee: { ...merged, password_hash: undefined, plain_temp_password: undefined },
        }),
      };
    }

    const empData = body.employee || {};
    const loginRequired = Boolean(body.loginRequired ?? empData.login_enabled);
    const loginMethod = !loginRequired
      ? 'offline'
      : body.loginMethod || empData.login_method || 'temporary_password';
    const rawPassword = typeof body.authPassword === 'string' ? body.authPassword.trim() : '';
    const precomputedHash = typeof body.passwordHash === 'string' ? body.passwordHash : '';
    const workRoles = Array.isArray(body.workRoles) ? body.workRoles : [];
    const createdBy = body.createdBy || 'Administrator';
    const requestId = body.requestId || '';
    const allowIdempotentRetry = Boolean(body.allowIdempotentRetry);

    const emailKey = (empData.email || '').trim().toLowerCase();
    const mobileDigits = (empData.mobile || '').replace(/\D/g, '');
    const employeeName = (empData.employee_name || empData.full_name || '').trim();

    if (!employeeName) {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: false,
          trace_id: traceId,
          error_code: 'EMPLOYEE_NAME_REQUIRED',
          message: 'Employee full name is required.',
        }),
      };
    }

    if (!emailKey || !/\S+@\S+\.\S+/.test(emailKey)) {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: false,
          trace_id: traceId,
          error_code: 'EMPLOYEE_EMAIL_INVALID',
          message: 'A valid email address is required.',
        }),
      };
    }

    if (loginRequired && loginMethod === 'temporary_password' && !rawPassword && !precomputedHash) {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: false,
          trace_id: traceId,
          error_code: 'EMPLOYEE_LOGIN_PASSWORD_REQUIRED',
          message: 'Temporary password is required when Login Enabled is set to Temporary Password.',
        }),
      };
    }

    // 1. Check existing employees in cloud for duplicates or idempotent retry
    const [existingUsers, existingTeam] = await Promise.all([
      listCloudDocs('user_accounts'),
      listCloudDocs('team_members'),
    ]);
    const allExisting = [...existingTeam, ...existingUsers].filter(
      (a) => a && typeof a === 'object' && a.id !== 'main'
    );

    const existingByEmail = allExisting.find(
      (a) => (a.email || '').trim().toLowerCase() === emailKey
    );

    if (existingByEmail) {
      const isSameSubmissionRetry =
        allowIdempotentRetry ||
        (requestId && existingByEmail.request_id === requestId) ||
        (existingByEmail.employee_name || '').trim().toLowerCase() === employeeName.toLowerCase();

      if (!isSameSubmissionRetry) {
        return {
          statusCode: 409,
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            trace_id: traceId,
            error_code: 'EMPLOYEE_DUPLICATE_EMAIL',
            message: `An employee with email "${emailKey}" already exists (${existingByEmail.employee_name || existingByEmail.employee_id}).`,
          }),
        };
      }
    }

    const existingByMobile =
      mobileDigits.length >= 7
        ? allExisting.find(
            (a) =>
              (a.mobile || '').replace(/\D/g, '') === mobileDigits &&
              (a.email || '').trim().toLowerCase() !== emailKey
          )
        : null;

    if (existingByMobile) {
      return {
        statusCode: 409,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: false,
          trace_id: traceId,
          error_code: 'EMPLOYEE_DUPLICATE_MOBILE',
          message: `An employee with mobile number "${empData.mobile}" already exists (${existingByMobile.employee_name || existingByMobile.employee_id}).`,
        }),
      };
    }

    // Determine deterministic Employee ID if not provided or if colliding with a different user
    let resolvedEmployeeId = empData.employee_id || '';
    if (existingByEmail && existingByEmail.employee_id) {
      resolvedEmployeeId = existingByEmail.employee_id;
    } else {
      const idTakenByOther = allExisting.some(
        (a) =>
          a.employee_id === resolvedEmployeeId &&
          (a.email || '').trim().toLowerCase() !== emailKey
      );
      if (!resolvedEmployeeId || idTakenByOther) {
        const maxNum = allExisting.reduce((max, acc) => {
          const num = parseInt(String(acc.employee_id || '').replace(/\D/g, '') || '1000', 10);
          return num > max ? num : max;
        }, 1006);
        resolvedEmployeeId = `EMP-${maxNum + 1}`;
      }
    }

    // 2. Provision Firebase Auth account if loginRequired === true
    let authUserId = existingByEmail?.auth_user_id || empData.auth_user_id || null;
    let invitationStatus = loginRequired
      ? loginMethod === 'invitation'
        ? 'invitation_pending'
        : 'active'
      : 'none';
    let invitationSentAt = null;
    let invitationError = null;

    const effectivePassword = loginRequired
      ? loginMethod === 'temporary_password'
        ? rawPassword
        : generateCryptoTempPassword()
      : '';

    const passwordHashToStore = loginRequired
      ? precomputedHash || (effectivePassword ? hashPasswordNode(effectivePassword) : '')
      : '';

    if (loginRequired && FIREBASE_API_KEY) {
      const signUpUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(
        FIREBASE_API_KEY
      )}`;
      const signUpRes = await httpsJsonRequest(signUpUrl, 'POST', {
        email: emailKey,
        password: effectivePassword || generateCryptoTempPassword(),
        returnSecureToken: true,
      });

      if (signUpRes.statusCode === 200 && signUpRes.json?.localId) {
        authUserId = signUpRes.json.localId;
      } else {
        const errMsg = signUpRes.json?.error?.message || '';
        if (errMsg === 'EMAIL_EXISTS') {
          if (effectivePassword) {
            const signInUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(
              FIREBASE_API_KEY
            )}`;
            const signInRes = await httpsJsonRequest(signInUrl, 'POST', {
              email: emailKey,
              password: effectivePassword,
              returnSecureToken: true,
            });
            if (signInRes.statusCode === 200 && signInRes.json?.localId) {
              authUserId = signInRes.json.localId;
            }
          }
          if (!authUserId) {
            authUserId =
              existingByEmail?.auth_user_id ||
              existingByEmail?.id ||
              `usr_${crypto.createHash('sha256').update(emailKey).digest('hex').slice(0, 20)}`;
          }
        } else if (
          errMsg === 'CONFIGURATION_NOT_FOUND' ||
          errMsg === 'OPERATION_NOT_ALLOWED' ||
          errMsg === 'ADMIN_ONLY_OPERATION'
        ) {
          // Project uses Firestore-backed SHA-256 Auth (`user_accounts` + `profiles`)
          authUserId =
            existingByEmail?.auth_user_id ||
            existingByEmail?.id ||
            `usr_${crypto.createHash('sha256').update(emailKey).digest('hex').slice(0, 20)}`;
        } else if (errMsg) {
          return {
            statusCode: 400,
            headers: CORS_HEADERS,
            body: JSON.stringify({
              ok: false,
              trace_id: traceId,
              error_code: `AUTH_PROVISION_FAILED:${errMsg}`,
              message: `Authentication account creation failed: ${errMsg}`,
            }),
          };
        }
      }

      if (loginMethod === 'invitation') {
        const oobUrl = `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(
          FIREBASE_API_KEY
        )}`;
        const oobRes = await httpsJsonRequest(oobUrl, 'POST', {
          requestType: 'PASSWORD_RESET',
          email: emailKey,
        });
        if (oobRes.statusCode === 200) {
          invitationStatus = 'invitation_sent';
          invitationSentAt = new Date().toISOString();
        } else {
          const oobErr = oobRes.json?.error?.message || '';
          invitationStatus = 'invitation_failed';
          invitationError =
            oobErr === 'CONFIGURATION_NOT_FOUND'
              ? 'Email invitation provider (SMTP / Identity Toolkit) is not configured on this project. Please use "Set Temporary Password" to configure employee login credentials directly.'
              : oobErr || 'Email invitation service could not dispatch the setup link.';
        }
      }
    }

    const nowIso = new Date().toISOString();
    const recordId =
      existingByEmail?.id ||
      authUserId ||
      `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const wsRole = (empData.workspace_role || empData.role_id || 'photographer').toLowerCase();
    const systemRole =
      wsRole === 'owner' || wsRole === 'administrator'
        ? 'admin'
        : wsRole === 'manager'
        ? 'manager'
        : 'staff';

    const cleanEmployeeRecord = {
      id: recordId,
      employee_id: resolvedEmployeeId,
      employee_name: employeeName,
      full_name: employeeName,
      profile_photo: empData.profile_photo || empData.photo_url || '',
      photo_url: empData.photo_url || empData.profile_photo || '',
      department: empData.department || 'Operations',
      username: empData.username || emailKey.split('@')[0],
      email: emailKey,
      email_address: emailKey,
      mobile: empData.mobile || '',
      mobile_number: empData.mobile || '',
      alternate_mobile: empData.alternate_mobile || '',
      password_hash: passwordHashToStore,
      role_id: wsRole,
      role_name: empData.role_name || wsRole.replace(/_/g, ' ').toUpperCase(),
      workspace_role: wsRole,
      workspace_type: empData.workspace_type || (loginMethod === 'crew_portal' ? 'production_crew' : 'crm_operations'),
      designation: empData.designation || empData.role_name || wsRole.replace(/_/g, ' ').toUpperCase(),
      employment_type: empData.employment_type || 'in_house',
      team_type: empData.team_type || empData.employment_type || 'in_house',
      employee_type: empData.employee_type || 'In-house Staff',
      specializations: Array.isArray(empData.specializations) ? empData.specializations : [],
      job_roles: Array.isArray(empData.job_roles) ? empData.job_roles : [],
      tenant_id: empData.tenant_id || 'studio_main',
      system_role: systemRole,
      module_access: empData.module_access || {},
      permission_template: empData.permission_template || 'custom_employee',
      action_permissions: empData.action_permissions || {},
      data_visibility_scope: empData.data_visibility_scope || 'assigned_records',
      module_data_scopes: empData.module_data_scopes || {},
      crew_portal_enabled: Boolean(empData.crew_portal_enabled ?? (empData.workspace_type === 'production_crew')),
      crew_portal_pin: empData.crew_portal_pin || '1234',
      auth_user_id: loginRequired ? authUserId || recordId : null,
      account_status: empData.account_status || 'active',
      status: empData.account_status || 'active',
      employment_status: empData.employment_status || empData.account_status || 'active',
      address: empData.address || '',
      payment_type: empData.payment_type || 'Monthly Salary',
      payment_status: empData.payment_status || 'Active for Payouts',
      notes: empData.notes || '',
      login_enabled: loginRequired,
      login_method: loginMethod,
      invitation_status: invitationStatus,
      invitation_sent_at: invitationSentAt,
      invitation_error: invitationError,
      is_active: empData.account_status !== 'inactive',
      last_login_at: existingByEmail?.last_login_at || null,
      failed_attempts: 0,
      locked_until: null,
      force_password_change: loginRequired,
      request_id: requestId || null,
      created_by: createdBy,
      created_at: existingByEmail?.created_at || nowIso,
      updated_at: nowIso,
    };

    const profileRecord = {
      id: recordId,
      email: emailKey,
      full_name: employeeName,
      avatar_url: cleanEmployeeRecord.profile_photo || null,
      role:
        systemRole === 'admin'
          ? 'admin'
          : wsRole === 'sales_executive'
          ? 'sales'
          : wsRole === 'videographer'
          ? 'videographer'
          : wsRole === 'photo_editor' || wsRole === 'video_editor' || wsRole === 'album_designer'
          ? 'editor'
          : wsRole === 'finance'
          ? 'finance'
          : 'photographer',
      workspace_role: wsRole,
      role_id: wsRole,
      role_name: cleanEmployeeRecord.role_name,
      system_role: systemRole,
      job_roles: cleanEmployeeRecord.job_roles,
      module_access: cleanEmployeeRecord.module_access,
      company: 'Trufocus Photography',
      phone: cleanEmployeeRecord.mobile || null,
      is_active: cleanEmployeeRecord.is_active,
      created_at: cleanEmployeeRecord.created_at,
      updated_at: nowIso,
      created_by: createdBy,
      deleted_at: null,
    };

    // 3. Write to Firestore collections in parallel
    const writeOps = [
      writeCloudDoc('user_accounts', recordId, cleanEmployeeRecord),
      writeCloudDoc('team_members', recordId, cleanEmployeeRecord),
      writeProfileDoc(recordId, profileRecord),
    ];

    if (workRoles.length > 0) {
      writeOps.push(
        (async () => {
          const existingRolesMap = (await readCloudDoc('employee_work_roles', 'main')) || {};
          const nextRolesMap = {
            ...(typeof existingRolesMap === 'object' && !Array.isArray(existingRolesMap)
              ? existingRolesMap
              : {}),
            [recordId]: workRoles,
            [resolvedEmployeeId]: workRoles,
          };
          return writeCloudDoc('employee_work_roles', 'main', nextRolesMap);
        })()
      );
    }

    const writeResults = await Promise.all(writeOps);
    if (!writeResults[0] && !writeResults[1]) {
      return {
        statusCode: 500,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: false,
          trace_id: traceId,
          error_code: 'FIRESTORE_WRITE_FAILED',
          message: 'Failed to persist employee record to cloud database.',
        }),
      };
    }

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        trace_id: traceId,
        employee: cleanEmployeeRecord,
        auth_user_id: cleanEmployeeRecord.auth_user_id,
        invitation_status: invitationStatus,
      }),
    };
  } catch (err) {
    console.error('[employee-provision] Error:', err);
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: false,
        trace_id: traceId,
        error_code: 'INTERNAL_PROVISION_ERROR',
        message: err.message || 'Unexpected server error while creating employee.',
      }),
    };
  }
};
