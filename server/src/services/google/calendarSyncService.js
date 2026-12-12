/**
 * EyeKart GO 04 — Google Calendar appointment sync (prepared).
 *
 * Authority rule: the website's appointment DB is authoritative. Calendar
 * is a mirror for staff awareness, never the source of truth. Double
 * booking is prevented by the DB itself (unique index
 * uq_active_appointment_slot on active appointments) — a Calendar write
 * never creates or confirms a booking.
 *
 * Sync rules enforced by the mapper below:
 *   - Minimal event info only: booking reference, generic summary, start,
 *     end, Africa/Nairobi timezone, private visibility.
 *   - NO patient name, phone, email, national id, notes, prescriptions or
 *     diagnoses in the event. Staff who need patient details open the
 *     admin appointment view.
 *   - NO invitations are sent (no attendees) until the invitation workflow
 *     and owner authorization are established — Calendar events are
 *     internal reminders only.
 *   - Reschedule / cancel are expressed as event updates/deletes driven by
 *     the DB appointment state machine, never the other way round.
 *   - No network call while unconfigured: the client returns
 *     AUTHORIZATION_REQUIRED and the admin status UI shows it honestly.
 */
'use strict';

const { readGoogleConfig } = require('../../config/google');

const FORBIDDEN_EVENT_FIELDS = Object.freeze([
  'patient_name', 'patient_phone', 'patient_email', 'national_id',
  'notes', 'prescription', 'diagnosis', 'clinical'
]);

function validateAppointmentForSync(appointment = {}) {
  const present = FORBIDDEN_EVENT_FIELDS.filter((field) => {
    const value = appointment[field];
    return value !== undefined && value !== null && String(value).trim() !== '';
  });
  if (present.length > 0) {
    return { ok: false, error: `Appointment carries fields that must never go to Calendar (${present.join(', ')}). Strip them before sync.` };
  }
  if (!appointment.booking_reference || !appointment.start_time || !appointment.end_time) {
    return { ok: false, error: 'Appointment needs booking_reference, start_time and end_time to sync.' };
  }
  if (new Date(appointment.end_time) <= new Date(appointment.start_time)) {
    return { ok: false, error: 'Appointment end_time must be after start_time.' };
  }
  return { ok: true };
}

/**
 * Build the minimal Calendar event for an appointment. The caller must
 * pass an already-stripped appointment (only booking_reference, start_time,
 * end_time, status, clinic name). Anything else is dropped.
 */
function buildCalendarEvent(appointment = {}) {
  const check = validateAppointmentForSync(appointment);
  if (!check.ok) throw new Error(check.error);
  const cfg = readGoogleConfig();
  return {
    summary: `Spexlens appointment — ${appointment.booking_reference}`,
    description: 'EyeKart appointment. Patient details are in the EyeKart admin appointment view — not in this event.',
    start: { dateTime: new Date(appointment.start_time).toISOString(), timeZone: cfg.calendar.timezone || 'Africa/Nairobi' },
    end: { dateTime: new Date(appointment.end_time).toISOString(), timeZone: cfg.calendar.timezone || 'Africa/Nairobi' },
    visibility: 'private',
    // No attendees: no invitations until the workflow + owner authorization
    // exist. Internal reminder only.
    attendees: [],
    status: appointment.status === 'CANCELLED' ? 'cancelled' : 'confirmed',
    extendedProperties: {
      private: {
        spexlens_booking_reference: String(appointment.booking_reference),
        spexlens_source: 'eyekart-appointments-db'
      }
    }
  };
}

async function createCalendarEvent({ event, accessToken, fetchImpl = fetch }) {
  const cfg = readGoogleConfig();
  if (!cfg.calendar.enabled || !cfg.drive.enabled || !cfg.drive.hasRefreshToken) {
    return { success: false, code: 'AUTHORIZATION_REQUIRED', error: 'Calendar sync is not authorized yet (Drive OAuth grant + GOOGLE_CALENDAR_ENABLED + GOOGLE_CALENDAR_ID required).' };
  }
  if (!cfg.calendar.calendarId) {
    return { success: false, code: 'CONFIGURATION_INCOMPLETE', error: 'No target calendar configured (GOOGLE_CALENDAR_ID).' };
  }
  if (!accessToken) {
    return { success: false, code: 'AUTHORIZATION_REQUIRED', error: 'No Google access token available for the Calendar write.' };
  }
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cfg.calendar.calendarId)}/events`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(event)
  });
  if (res.status === 429) return { success: false, code: 'RATE_LIMITED', error: 'Calendar API quota exceeded (HTTP 429). Retry with backoff.' };
  if (!res.ok) {
    return { success: false, code: res.status === 401 || res.status === 403 ? 'AUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR', error: `Calendar API error (HTTP ${res.status}).` };
  }
  const body = await res.json().catch(() => ({}));
  return { success: true, code: 'OK', eventId: body.id || null, htmlLink: body.htmlLink || null };
}

module.exports = { FORBIDDEN_EVENT_FIELDS, validateAppointmentForSync, buildCalendarEvent, createCalendarEvent };
