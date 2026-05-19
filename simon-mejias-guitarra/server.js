/**
 * server.js · Curso de Guitarra — Simón Mejías
 * Backend Node.js + Express para captura de leads e inscripciones
 */

'use strict';

const express = require('express');
const path    = require('path');
const fs      = require('fs');

const app  = express();
const PORT = process.env.PORT || 3000;

/* ================================================================
   MIDDLEWARE
================================================================ */
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

/* ================================================================
   PERSISTENCIA SIMULADA
   En producción reemplaza esto con una conexión real a tu base de
   datos (PostgreSQL, MongoDB, MySQL, etc.).
================================================================ */
const DB_FILE = path.join(__dirname, 'data', 'alumnos.json');

function initDB() {
  const dir = path.join(__dirname, 'data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify([], null, 2), 'utf8');
}

function readAlumnos() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function saveAlumno(alumno) {
  const alumnos = readAlumnos();

  /* Evitar duplicados por email */
  const yaExiste = alumnos.some(a => a.email.toLowerCase() === alumno.email.toLowerCase());
  if (yaExiste) return { duplicado: true };

  alumnos.push(alumno);
  fs.writeFileSync(DB_FILE, JSON.stringify(alumnos, null, 2), 'utf8');
  return { duplicado: false, alumno };
}

/* ================================================================
   VALIDACIONES
================================================================ */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const NIVELES_VALIDOS = new Set([
  'principiante-absoluto',
  'principiante-basico',
  'intermedio',
  'acustica',
  'clasica',
  'electrica',
  'sin-guitarra',
]);

function validarInscripcion({ nombre, email, nivel }) {
  const errores = [];

  if (!nombre || nombre.trim().length < 2)
    errores.push('El nombre debe tener al menos 2 caracteres.');

  if (!email || !EMAIL_REGEX.test(email.trim()))
    errores.push('El formato del correo electrónico no es válido.');

  if (!nivel || !NIVELES_VALIDOS.has(nivel))
    errores.push('Selecciona un nivel o tipo de guitarra válido.');

  return errores;
}

/* ================================================================
   SIMULACIÓN DE PASARELA DE PAGOS
   En producción conecta aquí tu proveedor real:
     · Stripe   → stripe.paymentIntents.create(...)
     · PayPal   → paypal.orders.create(...)
     · Webpay   → webpay.transaction.create(...)
     · MercadoPago → mercadopago.preference.create(...)
================================================================ */
async function procesarPago({ nombre, email, monto = 97 }) {
  /* --- MOCK: simula latencia de la pasarela (300 ms) --- */
  await new Promise(resolve => setTimeout(resolve, 300));

  /* Ejemplo con Stripe (comentado):
  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  const paymentIntent = await stripe.paymentIntents.create({
    amount: monto * 100,         // en centavos
    currency: 'usd',
    receipt_email: email,
    metadata: { alumno: nombre },
  });
  return { ok: true, paymentId: paymentIntent.id };
  */

  /* Retorna un ID simulado */
  return {
    ok: true,
    paymentId: `MOCK-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    monto,
  };
}

/* ================================================================
   RUTA: POST /api/inscripcion
================================================================ */
app.post('/api/inscripcion', async (req, res) => {
  const { nombre, email, nivel } = req.body;

  /* 1. Validaciones de servidor */
  const errores = validarInscripcion({ nombre, email, nivel });
  if (errores.length > 0) {
    return res.status(400).json({
      ok: false,
      error: errores[0],
      errores,
    });
  }

  const nombreLimpio = nombre.trim();
  const emailLimpio  = email.trim().toLowerCase();

  /* 2. Verificar si el email ya está registrado */
  const alumnos = readAlumnos();
  if (alumnos.some(a => a.email === emailLimpio)) {
    return res.status(409).json({
      ok: false,
      error: `Este correo ya está inscrito. ¿Olvidaste tu acceso? Escríbenos a soporte@simonmejias.com`,
    });
  }

  /* 3. Procesamiento del pago (mock) */
  let pago;
  try {
    pago = await procesarPago({ nombre: nombreLimpio, email: emailLimpio });
  } catch (err) {
    console.error('[Pago] Error en la pasarela:', err);
    return res.status(502).json({
      ok: false,
      error: 'No pudimos procesar el pago en este momento. Intenta nuevamente.',
    });
  }

  if (!pago.ok) {
    return res.status(402).json({
      ok: false,
      error: 'El pago fue rechazado. Verifica tus datos e intenta nuevamente.',
    });
  }

  /* 4. Guardar alumno en la "base de datos" */
  const nuevoAlumno = {
    id:        `ALU-${Date.now()}`,
    nombre:    nombreLimpio,
    email:     emailLimpio,
    nivel,
    paymentId: pago.paymentId,
    monto:     pago.monto,
    fechaInscripcion: new Date().toISOString(),
  };

  const resultado = saveAlumno(nuevoAlumno);

  if (resultado.duplicado) {
    /* Raza condition: doble envío simultáneo */
    return res.status(409).json({
      ok: false,
      error: 'Este correo ya está registrado en el curso.',
    });
  }

  /* 5. Log en consola (en prod usa un logger como Winston/Pino) */
  console.log(`[Inscripción] Nuevo alumno: ${nombreLimpio} <${emailLimpio}> · Pago: ${pago.paymentId}`);

  /* 6. Respuesta exitosa */
  return res.status(201).json({
    ok: true,
    mensaje: `¡Bienvenido/a ${nombreLimpio}! Tu inscripción fue exitosa. Simón Mejías te acompaña desde hoy en tu camino musical. Revisa tu correo ${emailLimpio} para acceder al curso.`,
    alumno: {
      id:    nuevoAlumno.id,
      nombre: nombreLimpio,
      email:  emailLimpio,
    },
  });
});

/* ================================================================
   RUTA: GET /api/alumnos  (solo para desarrollo/testing)
   ⚠ Elimina o protege este endpoint en producción con autenticación.
================================================================ */
if (process.env.NODE_ENV !== 'production') {
  app.get('/api/alumnos', (_req, res) => {
    res.json({ ok: true, alumnos: readAlumnos() });
  });
}

/* ================================================================
   FALLBACK: Sirve index.html para cualquier ruta no definida (SPA)
================================================================ */
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/* ================================================================
   MANEJO GLOBAL DE ERRORES
================================================================ */
app.use((err, _req, res, _next) => {
  console.error('[Error]', err.message);
  res.status(500).json({
    ok: false,
    error: 'Error interno del servidor. Por favor intenta más tarde.',
  });
});

/* ================================================================
   INICIO DEL SERVIDOR
================================================================ */
initDB();

app.listen(PORT, () => {
  console.log(`\n🎸 Servidor de Simón Mejías · Guitarra Course`);
  console.log(`   Corriendo en http://localhost:${PORT}`);
  console.log(`   Entorno: ${process.env.NODE_ENV || 'development'}\n`);
});

module.exports = app;
