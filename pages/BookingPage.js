const { pickCalendarDate } = require('../utils/dateHelper');

// Used for domestic flights when config/passenger.json has no "cnic" (must be exactly 13 digits)
const DEFAULT_TEST_CNIC = '3520212345671';

class BookingPage {
  /**
   * Handles the 5-step checkout flow at `/flight/passengers/flight-extra`:
   * Passengers -> Options -> Review -> Payment -> Booking Created (PNR).
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    this.firstNameInput = page.locator('input[placeholder="First name"]');
    this.lastNameInput = page.locator('input[placeholder="Last name"]');
    this.emailInput = page.locator('input[placeholder="Email address"]');
    this.phoneInput = page.locator('input[type="tel"]').first();
    this.passportInput = page.locator('input[placeholder="Enter Passport Number"]');
    this.cnicInput = page.locator('input[placeholder="Enter CNIC"]');
    this.dobButton = page.locator('button:has-text("Date of Birth")').first();
    this.expiryButton = page.locator('button:has-text("Passport Expiry Date")').first();

    this.continueToOptionsBtn = page.locator('button:has-text("Continue to Options")').first();
    this.continueToReviewBtn = page.locator('button:has-text("Continue to Review")').first();
    this.continueToPaymentBtn = page.locator('button:has-text("Continue to Payment")').first();
    this.submitBookingBtn = page.locator('button:has-text("Submit Booking")').first();
    this.generateTicketBtn = page.locator('button:has-text("Generate Ticket")').first();
  }

  async waitForPassengerForm() {
    await this.firstNameInput.waitFor({ state: 'visible', timeout: 30000 });
  }

  async fillPassengerDetails(passenger) {
    await this.waitForPassengerForm();

    const title = passenger.title || 'Mr';
    await this.page.getByRole('button', { name: new RegExp(`^${title}$`, 'i') }).first().click();

    await this.firstNameInput.fill(passenger.firstName);
    await this.lastNameInput.fill(passenger.lastName);
    await this.emailInput.fill(passenger.email);
    await this.phoneInput.fill(passenger.phone);

    await pickCalendarDate(this.page, this.dobButton, passenger.dob);

    // Domestic flights (e.g. ISB-KHI) show a Passport/CNIC selector that defaults to CNIC
    // ("Enter CNIC", exactly 13 digits) and no Passport Expiry Date. International flights
    // show only "Enter Passport Number" + expiry.
    await Promise.race([
      this.passportInput.waitFor({ state: 'visible', timeout: 10000 }),
      this.cnicInput.waitFor({ state: 'visible', timeout: 10000 }),
    ]).catch(() => {});

    if (await this.cnicInput.isVisible().catch(() => false)) {
      const cnic = String(passenger.cnic || DEFAULT_TEST_CNIC).replace(/\D/g, '').slice(0, 13);
      await this.cnicInput.fill(cnic);
      return;
    }

    await this.passportInput.fill(passenger.passportNumber);
    await pickCalendarDate(this.page, this.expiryButton, passenger.passportExpiry);
  }

  async continueFromPassengersToOptions() {
    await this.continueToOptionsBtn.scrollIntoViewIfNeeded();
    await this.continueToOptionsBtn.click();
    await this.page.locator('text=Enhance Your Travel Experience').waitFor({ state: 'visible', timeout: 25000 });
  }

  async continueFromOptionsToReview() {
    await this.continueToReviewBtn.scrollIntoViewIfNeeded();
    await this.continueToReviewBtn.click();
    await this.continueToPaymentBtn.waitFor({ state: 'visible', timeout: 25000 });
  }

  async continueFromReviewToPayment(timeoutMs = 60000) {
    await this.continueToPaymentBtn.scrollIntoViewIfNeeded();
    await this.continueToPaymentBtn.click();
    await this.submitBookingBtn.waitFor({ state: 'visible', timeout: timeoutMs });
  }

  /**
   * Clicks Submit Booking and waits for "Booking Created Successfully" + PNR badge.
   */
  async submitAndCaptureOutcome(apiSniffer, timeoutMs = 60000) {
    await this.page.waitForTimeout(800);
    await this.submitBookingBtn.scrollIntoViewIfNeeded();
    await this.submitBookingBtn.click();

    // Wait briefly for transition; if button didn't trigger yet, retry click once
    const transitioned = await Promise.race([
      this.page.locator('text=Saving booking...').waitFor({ state: 'visible', timeout: 4000 }).then(() => true),
      this.page.locator('text=Booking Created Successfully').waitFor({ state: 'visible', timeout: 4000 }).then(() => true),
      this.generateTicketBtn.waitFor({ state: 'visible', timeout: 4000 }).then(() => true),
    ]).catch(() => false);

    if (!transitioned && (await this.submitBookingBtn.isVisible().catch(() => false))) {
      await this.submitBookingBtn.click().catch(() => {});
    }

    const outcome = await Promise.race([
      this.page.locator('text=Booking Created Successfully').waitFor({ state: 'visible', timeout: timeoutMs }).then(() => 'BOOKED'),
      this.generateTicketBtn.waitFor({ state: 'visible', timeout: timeoutMs }).then(() => 'BOOKED'),
    ]).catch(() => 'TIMEOUT');

    await this.page.waitForTimeout(800);

    const bodyText = await this.page.locator('body').innerText();
    const uiPnrMatch = bodyText.match(/PNR:\s*([A-Z0-9]{5,8})/i);
    let pnr = uiPnrMatch ? uiPnrMatch[1] : '';

    const retrieveList = apiSniffer.getRetrieveResponses();
    const latestRetrieve = retrieveList[retrieveList.length - 1];
    if (!pnr && latestRetrieve?.json?.data) {
      pnr =
        latestRetrieve.json.data.offer_details?.offerId ||
        latestRetrieve.json.data.ticketing_details?.[0]?.pnr ||
        '';
    }

    const bookingList = apiSniffer.getBookingResponses();
    const latestBooking = bookingList[bookingList.length - 1];
    const errors = apiSniffer.getErrors();
    const apiError = errors.map((e) => `[${e.status}] ${e.message}`).join(' | ');

    if (outcome === 'BOOKED' && (pnr || latestBooking?.json?.success)) {
      return {
        stageReached: 'Booking Created',
        status: 'PASSED',
        pnr: pnr || 'UNKNOWN',
        ticketNumber: '',
        apiError,
      };
    }

    return {
      stageReached: 'Payment / Submit Booking',
      status: 'FAILED',
      pnr: pnr || '',
      ticketNumber: '',
      apiError: apiError || `Booking did not confirm within ${timeoutMs}ms (outcome=${outcome})`,
    };
  }

  /**
   * Clicks "Generate Ticket" and captures the Next.js `createTicket` Server Action result.
   */
  async generateTicketAndCapture(apiSniffer, timeoutMs = 60000) {
    const beforeCount = apiSniffer.getTicketResponses().length;
    await this.generateTicketBtn.waitFor({ state: 'visible', timeout: 15000 });
    await this.generateTicketBtn.scrollIntoViewIfNeeded();
    await this.generateTicketBtn.click();

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (apiSniffer.getTicketResponses().length > beforeCount) {
        break;
      }
      await this.page.waitForTimeout(400);
    }

    await this.page.waitForTimeout(1000);

    const responses = apiSniffer.getTicketResponses();
    const latest = responses.length > beforeCount ? responses[responses.length - 1] : null;
    const httpStatus = latest?.status ?? 0;
    const payload = latest?.json?.data || latest?.json || {};

    const bodyText = await this.page.locator('body').innerText();
    const uiTicketMatch = bodyText.match(/Ticket(?:\s*No\.?|\s*Number)?:\s*([A-Z0-9-]{6,20})/i);
    const ticketNumber =
      payload.ticket_number ||
      payload.data?.ticket_number ||
      payload.data?.ticketing_details?.[0]?.ticket_number ||
      (uiTicketMatch ? uiTicketMatch[1] : '');

    if (latest && httpStatus >= 200 && httpStatus < 400 && payload.success !== false) {
      return {
        ok: true,
        stageReached: 'Ticket Generated',
        status: 'PASSED',
        ticketNumber: ticketNumber || 'ISSUED',
        apiError: '',
      };
    }

    const msg = payload.message || payload.error || (latest ? `HTTP ${httpStatus}` : 'No createTicket response received');
    return {
      ok: false,
      stageReached: 'Booking Created (Ticket Failed)',
      status: 'BOOKED_TICKET_FAILED',
      ticketNumber: '',
      apiError: `[${httpStatus || 'ERR'}] ${msg}`,
    };
  }
}

module.exports = { BookingPage };
