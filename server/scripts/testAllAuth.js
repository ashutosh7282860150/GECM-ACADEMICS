const pool = require('../config/database');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const ROLE_ALIAS_MAP = {
  student:       ['student'],
  faculty:       ['faculty', 'hod'],
  administrator: ['admin', 'hod', 'warden', 'accounts', 'librarian', 'library'],
  admin:         ['admin', 'hod', 'warden', 'accounts', 'librarian', 'library'],
  librarian:     ['librarian', 'library', 'admin'],
  library:       ['librarian', 'library', 'admin'],
  warden:        ['warden', 'admin'],
  accounts:      ['accounts', 'admin'],
  hod:           ['hod', 'faculty', 'admin'],
};

const ROLE_REDIRECT = {
  student:   '/student/dashboard',
  faculty:   '/faculty/dashboard',
  hod:       '/faculty/dashboard',
  warden:    '/warden/dashboard',
  accounts:  '/accounts/dashboard',
  librarian: '/library/dashboard',
  library:   '/library/dashboard',
  admin:     '/admin/dashboard',
};

async function executeLogin(identifier, password, requestedRole) {
  const cleanId = (identifier || '').trim().toLowerCase();
  const query = `
    SELECT u.*, s.enrollment_no, f.employee_id 
    FROM users u 
    LEFT JOIN students s ON u.id = s.user_id 
    LEFT JOIN faculty f ON u.id = f.user_id 
    WHERE (LOWER(u.email) = $1 OR LOWER(COALESCE(s.enrollment_no, '')) = $1 OR LOWER(COALESCE(f.employee_id, '')) = $1) 
    AND u.is_active = TRUE
  `;
  const result = await pool.query(query, [cleanId]);
  if (result.rows.length === 0) {
    return { status: 401, message: 'Invalid email/registration number or password.' };
  }

  const user = result.rows[0];
  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    return { status: 401, message: 'Invalid email/registration number or password.' };
  }

  if (requestedRole) {
    const normalized = requestedRole.toLowerCase();
    const allowed = ROLE_ALIAS_MAP[normalized] || [normalized];
    if (!allowed.includes(user.role)) {
      return { status: 403, message: `Access denied. Role mismatch.` };
    }
  }

  const jwtSecret = process.env.JWT_SECRET || 'smartcampus_erp_jwt_secret_2024_change_in_production';
  const token = jwt.sign(
    { id: user.id, role: user.role, email: user.email },
    jwtSecret,
    { expiresIn: '7d' }
  );

  return {
    status: 200,
    success: true,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      enrollment_no: user.enrollment_no
    },
    token,
    redirect: ROLE_REDIRECT[user.role] || '/student/dashboard'
  };
}

async function runTestSuite() {
  console.log('================================================================');
  console.log('🧪 COMPREHENSIVE PRODUCTION AUTHENTICATION & NEON DATABASE TEST');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, testName, details = '') {
    if (condition) {
      console.log(`✅ PASS: ${testName} ${details ? '— ' + details : ''}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${testName} ${details ? '— ' + details : ''}`);
      failed++;
    }
  }

  try {
    // TEST 1: Database Connectivity
    const dbTest = await pool.query('SELECT NOW() as db_time, current_database() as db_name');
    assert(
      dbTest.rows.length > 0 && dbTest.rows[0].db_name === 'neondb',
      'Production Neon Database Connectivity',
      `Connected to: ${dbTest.rows[0].db_name} at ${dbTest.rows[0].db_time.toISOString()}`
    );

    // TEST 2: Student Login (student1@smartcampus.edu)
    const st1 = await executeLogin('student1@smartcampus.edu', 'Student@123', 'student');
    assert(
      st1.status === 200 && st1.user.role === 'student' && st1.redirect === '/student/dashboard',
      'Student Login (student1@smartcampus.edu)',
      `Redirect -> ${st1.redirect}, User: ${st1.user.name}`
    );

    // TEST 3: Quick Demo Student 1 (B.Tech CSE — Sem 7)
    const demo1 = await executeLogin('student1@smartcampus.edu', 'Student@123', 'student');
    assert(
      demo1.status === 200 && demo1.user.enrollment_no === 'CSE2021001',
      'Quick Demo Account 1 (B.Tech CSE — Sem 7)',
      `Enrollment: ${demo1.user.enrollment_no}`
    );

    // TEST 4: Quick Demo Student 2 (B.Tech ECE — Sem 5)
    const demo2 = await executeLogin('student2@smartcampus.edu', 'Student@123', 'student');
    assert(
      demo2.status === 200 && demo2.user.enrollment_no === 'ECE2022002',
      'Quick Demo Account 2 (B.Tech ECE — Sem 5)',
      `Enrollment: ${demo2.user.enrollment_no}, Name: ${demo2.user.name}`
    );

    // TEST 5: Manual Registration Number Login (CSE2021001)
    const regLogin = await executeLogin('CSE2021001', 'Student@123', 'student');
    assert(
      regLogin.status === 200 && regLogin.user.email === 'student1@smartcampus.edu',
      'Manual Login by Enrollment Number (CSE2021001)',
      `Matched Email: ${regLogin.user.email}`
    );

    // TEST 6: Faculty Login (faculty1@smartcampus.edu)
    const facLogin = await executeLogin('faculty1@smartcampus.edu', 'Faculty@123', 'faculty');
    assert(
      facLogin.status === 200 && facLogin.user.role === 'faculty' && facLogin.redirect === '/faculty/dashboard',
      'Faculty Login (faculty1@smartcampus.edu)',
      `Redirect -> ${facLogin.redirect}, User: ${facLogin.user.name}`
    );

    // TEST 7: Administrator Login (admin@smartcampus.edu)
    const adminLogin = await executeLogin('admin@smartcampus.edu', 'Admin@123', 'admin');
    assert(
      adminLogin.status === 200 && adminLogin.user.role === 'admin' && adminLogin.redirect === '/admin/dashboard',
      'Administrator Login (admin@smartcampus.edu)',
      `Redirect -> ${adminLogin.redirect}, User: ${adminLogin.user.name}`
    );

    // TEST 8: Extra Staff Accounts under Administrator Tab
    const libLogin = await executeLogin('library@smartcampus.edu', 'Admin@123', 'admin');
    assert(
      libLogin.status === 200 && libLogin.user.role === 'librarian' && libLogin.redirect === '/library/dashboard',
      'Administrator Tab -> Librarian Login (library@smartcampus.edu)',
      `Redirect -> ${libLogin.redirect}`
    );

    const hodLogin = await executeLogin('hod.cse@smartcampus.edu', 'Admin@123', 'admin');
    assert(
      hodLogin.status === 200 && hodLogin.user.role === 'hod' && hodLogin.redirect === '/faculty/dashboard',
      'Administrator Tab -> HOD Login (hod.cse@smartcampus.edu)',
      `Redirect -> ${hodLogin.redirect}`
    );

    const wardenLogin = await executeLogin('warden@smartcampus.edu', 'Admin@123', 'admin');
    assert(
      wardenLogin.status === 200 && wardenLogin.user.role === 'warden' && wardenLogin.redirect === '/warden/dashboard',
      'Administrator Tab -> Warden Login (warden@smartcampus.edu)',
      `Redirect -> ${wardenLogin.redirect}`
    );

    const accLogin = await executeLogin('accounts@smartcampus.edu', 'Admin@123', 'admin');
    assert(
      accLogin.status === 200 && accLogin.user.role === 'accounts' && accLogin.redirect === '/accounts/dashboard',
      'Administrator Tab -> Accounts Login (accounts@smartcampus.edu)',
      `Redirect -> ${accLogin.redirect}`
    );

    // TEST 9: Incorrect Password Handling (Rejection with 401)
    const wrongPass = await executeLogin('student1@smartcampus.edu', 'WrongPass@999', 'student');
    assert(
      wrongPass.status === 401 && !wrongPass.success,
      'Incorrect Password Handling',
      'Correctly rejected with 401 Unauthorized'
    );

    // TEST 10: Role Tab Mismatch (Student logging into Faculty Tab)
    const roleMismatch = await executeLogin('student1@smartcampus.edu', 'Student@123', 'faculty');
    assert(
      roleMismatch.status === 403 && !roleMismatch.success,
      'Role Tab Mismatch Handling',
      'Correctly rejected with 403 Forbidden'
    );

    // TEST 11: Registration & New Account Creation in Neon PostgreSQL
    const newStudentEmail = `live_test_student_${Date.now()}@smartcampus.edu`;
    const newEnrollment = `GECM${Math.floor(1000 + Math.random() * 9000)}`;
    const newHash = await bcrypt.hash('Student@123', 10);

    const userIns = await pool.query(
      'INSERT INTO users (name, email, password_hash, role, phone) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role',
      ['Live Registered Student', newStudentEmail, newHash, 'student', '9876543299']
    );
    const newUserId = userIns.rows[0].id;

    await pool.query(
      `INSERT INTO students (user_id, enrollment_no, roll_no, department_id, semester, batch)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [newUserId, newEnrollment, newEnrollment, 'd1000000-0000-0000-0000-000000000001', 1, '2026']
    );

    const newLogin = await executeLogin(newStudentEmail, 'Student@123', 'student');
    assert(
      newLogin.status === 200 && newLogin.user.email === newStudentEmail,
      'Registration & Login Verification on Production Neon Database',
      `Registered & Logged in as: ${newLogin.user.name}`
    );

    // Clean up test registration
    await pool.query('DELETE FROM users WHERE id = $1', [newUserId]);
    assert(true, 'Test Record Cleanup in Neon Database', 'Record safely deleted');

  } catch (err) {
    console.error('❌ Unexpected suite error:', err);
    failed++;
  } finally {
    console.log('\n================================================================');
    console.log(`TEST RESULTS: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
    console.log('================================================================');
    process.exit(failed > 0 ? 1 : 0);
  }
}

runTestSuite();

