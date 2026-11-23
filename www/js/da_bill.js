/* Daily Allowance (DA) Bill Management Module for Jago Corporation PLC */

const DEFAULT_DA_CONFIG = {
  currentRate: 120,
  defaultOffDays: [5], // 5 = Friday
  effectiveDate: '2026-01-01',
  rateHistory: [
    {
      rate: 120,
      effectiveDate: '2026-01-01',
      changedDate: '2026-01-01',
      changedBy: 'nazmul',
      note: 'Initial standard Daily Allowance (৳120/working day)'
    }
  ]
};

const DAManager = {
  filterMode: 'month', // 'month' | 'range'
  activeMonth: null,   // e.g. '2026-11'
  startDate: null,     // e.g. '2026-11-01'
  endDate: null,       // e.g. '2026-11-30'
  statusFilter: 'all', // 'all' | 'remaining' | 'paid' | 'working' | 'off'
  searchTerm: '',

  init() {
    const now = new Date();
    const yr = now.getFullYear();
    const mo = String(now.getMonth() + 1).padStart(2, '0');

    if (!this.activeMonth) {
      this.activeMonth = `${yr}-${mo}`;
    }
    if (!this.startDate) {
      this.startDate = `${yr}-${mo}-01`;
    }
    if (!this.endDate) {
      const lastDay = new Date(yr, now.getMonth() + 1, 0).getDate();
      this.endDate = `${yr}-${mo}-${String(lastDay).padStart(2, '0')}`;
    }

    this.bindEvents();
  },

  bindEvents() {
    if (typeof document === 'undefined') return;

    const monthSelect = document.getElementById('daMonthSelect');
    if (monthSelect) {
      monthSelect.addEventListener('change', (e) => {
        this.activeMonth = e.target.value;
        const [y, m] = this.activeMonth.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        this.startDate = `${this.activeMonth}-01`;
        this.endDate = `${this.activeMonth}-${String(lastDay).padStart(2, '0')}`;
        this.renderDABillTab();
      });
    }

    const startInput = document.getElementById('daStartDateInput');
    if (startInput) {
      startInput.addEventListener('change', (e) => {
        this.startDate = e.target.value;
        this.renderDABillTab();
      });
    }

    const endInput = document.getElementById('daEndDateInput');
    if (endInput) {
      endInput.addEventListener('change', (e) => {
        this.endDate = e.target.value;
        this.renderDABillTab();
      });
    }

    const searchInput = document.getElementById('daSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchTerm = e.target.value.toLowerCase().trim();
        this.renderTableOnly();
      });
    }

    const statusFilterSelect = document.getElementById('daStatusFilterSelect');
    if (statusFilterSelect) {
      statusFilterSelect.addEventListener('change', (e) => {
        this.statusFilter = e.target.value;
        this.renderTableOnly();
      });
    }
  },

  getDAConfig() {
    let cfg = Storage.get(STORAGE_KEYS.DA_CONFIG, null);
    if (!cfg || typeof cfg !== 'object') {
      cfg = JSON.parse(JSON.stringify(DEFAULT_DA_CONFIG));
      Storage.set(STORAGE_KEYS.DA_CONFIG, cfg);
    }
    if (!cfg.currentRate) cfg.currentRate = 120;
    if (!Array.isArray(cfg.rateHistory)) cfg.rateHistory = DEFAULT_DA_CONFIG.rateHistory;
    return cfg;
  },

  updateDARate(newRate, effectiveDate, note = '') {
    const rateNum = parseFloat(newRate);
    if (isNaN(rateNum) || rateNum <= 0) {
      alert('Please enter a valid positive DA rate amount.');
      return false;
    }

    const cfg = this.getDAConfig();
    const currentUser = SessionManager.getCurrentUser();
    const activeUserName = currentUser ? currentUser.userId : 'nazmul';

    const historyEntry = {
      rate: rateNum,
      oldRate: cfg.currentRate,
      effectiveDate: effectiveDate || new Date().toISOString().split('T')[0],
      changedDate: new Date().toISOString().split('T')[0],
      changedBy: activeUserName,
      note: note.trim() || `Rate updated from ৳${cfg.currentRate} to ৳${rateNum}`
    };

    cfg.currentRate = rateNum;
    cfg.effectiveDate = historyEntry.effectiveDate;
    cfg.rateHistory.unshift(historyEntry);

    Storage.set(STORAGE_KEYS.DA_CONFIG, cfg);
    Storage.autoSaveLifetimeBackup();
    Storage.pushToPhpServer();

    this.renderDABillTab();
    return true;
  },

  getDutyOverrides() {
    return Storage.get(STORAGE_KEYS.DA_OVERRIDES, {});
  },

  setDutyOverride(dateStr, status, rate = null, remark = '') {
    const overrides = this.getDutyOverrides();
    if (status === 'standard') {
      delete overrides[dateStr];
    } else {
      overrides[dateStr] = {
        status, // 'duty' | 'off'
        rate: rate !== null ? parseFloat(rate) : null,
        remark: remark.trim()
      };
    }
    Storage.set(STORAGE_KEYS.DA_OVERRIDES, overrides);
    Storage.autoSaveLifetimeBackup();
    Storage.pushToPhpServer();

    this.renderDABillTab();
  },

  toggleDayDuty(dateStr) {
    const overrides = this.getDutyOverrides();
    const existing = overrides[dateStr];
    const dateObj = new Date(dateStr + 'T12:00:00');
    const isFriday = dateObj.getDay() === 5;

    if (!existing) {
      if (isFriday) {
        this.setDutyOverride(dateStr, 'duty', null, 'Special Friday Duty');
      } else {
        this.setDutyOverride(dateStr, 'off', 0, 'Leave / Holiday');
      }
    } else {
      this.setDutyOverride(dateStr, 'standard');
    }
  },

  // Office Last Paid Date (User's Auto-Calculation anchor)
  getLastPaidDate() {
    return Storage.get(STORAGE_KEYS.DA_LAST_PAID_DATE, '') || '';
  },

  setLastPaidDate(dateVal) {
    const cleanDate = dateVal ? dateVal.trim() : '';
    Storage.set(STORAGE_KEYS.DA_LAST_PAID_DATE, cleanDate);
    Storage.autoSaveLifetimeBackup();
    Storage.pushToPhpServer();
    this.renderDABillTab();
  },

  handleLastPaidDateChange(val) {
    this.setLastPaidDate(val);
  },

  clearLastPaidDate() {
    this.setLastPaidDate('');
  },

  // Filter Mode Management
  setFilterMode(mode) {
    this.filterMode = mode;
    if (mode === 'month') {
      if (!this.activeMonth) {
        const now = new Date();
        this.activeMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      }
      const [y, m] = this.activeMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      this.startDate = `${this.activeMonth}-01`;
      this.endDate = `${this.activeMonth}-${String(lastDay).padStart(2, '0')}`;
    }
    this.renderDABillTab();
  },

  setQuickRange(type) {
    const now = new Date();
    const yr = now.getFullYear();
    const mo = now.getMonth();
    const todayStr = now.toISOString().split('T')[0];

    switch (type) {
      case 'thisMonth': {
        const firstDay = `${yr}-${String(mo + 1).padStart(2, '0')}-01`;
        const lastDayNum = new Date(yr, mo + 1, 0).getDate();
        const lastDay = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
        this.startDate = firstDay;
        this.endDate = lastDay;
        this.activeMonth = `${yr}-${String(mo + 1).padStart(2, '0')}`;
        this.filterMode = 'month';
        break;
      }
      case 'lastMonth': {
        const prevMonthDate = new Date(yr, mo - 1, 1);
        const pYr = prevMonthDate.getFullYear();
        const pMo = prevMonthDate.getMonth() + 1;
        const lastDayNum = new Date(pYr, pMo, 0).getDate();
        this.startDate = `${pYr}-${String(pMo).padStart(2, '0')}-01`;
        this.endDate = `${pYr}-${String(pMo).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
        this.activeMonth = `${pYr}-${String(pMo).padStart(2, '0')}`;
        this.filterMode = 'month';
        break;
      }
      case 'last30Days': {
        const past30 = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
        this.startDate = past30.toISOString().split('T')[0];
        this.endDate = todayStr;
        this.filterMode = 'range';
        break;
      }
      case 'thisYear': {
        this.startDate = `${yr}-01-01`;
        this.endDate = todayStr;
        this.filterMode = 'range';
        break;
      }
      case 'all': {
        this.startDate = '2026-01-01';
        this.endDate = todayStr;
        this.filterMode = 'range';
        break;
      }
    }

    this.renderDABillTab();
  },

  getDAPayments() {
    return Storage.get(STORAGE_KEYS.DA_PAYMENTS, []);
  },

  logDAPayment(paymentData) {
    const payments = this.getDAPayments();
    const newPayment = {
      id: 'dapay-' + Math.random().toString(36).substr(2, 9),
      month: paymentData.month || this.activeMonth,
      paymentDate: paymentData.paymentDate || new Date().toISOString().split('T')[0],
      amount: parseFloat(paymentData.amount) || 0,
      method: paymentData.method || 'Bank Transfer',
      remark: paymentData.remark ? paymentData.remark.trim() : 'Office Reimbursement',
      createdAt: new Date().toISOString()
    };

    payments.unshift(newPayment);
    Storage.set(STORAGE_KEYS.DA_PAYMENTS, payments);
    Storage.autoSaveLifetimeBackup();
    Storage.pushToPhpServer();

    // Auto-update last paid date to paymentDate if newer
    const currentLastPaid = this.getLastPaidDate();
    if (!currentLastPaid || newPayment.paymentDate >= currentLastPaid) {
      this.setLastPaidDate(newPayment.paymentDate);
    } else {
      this.renderDABillTab();
    }

    return newPayment;
  },

  deleteDAPayment(id) {
    if (!confirm('Are you sure you want to delete this payment record?')) return;
    let payments = this.getDAPayments();
    payments = payments.filter(p => p.id !== id);
    Storage.set(STORAGE_KEYS.DA_PAYMENTS, payments);
    Storage.autoSaveLifetimeBackup();
    Storage.pushToPhpServer();

    this.renderDABillTab();
  },

  // Core Schedule & Calculation Engine
  getSchedule() {
    let startStr = this.startDate;
    let endStr = this.endDate;

    if (this.filterMode === 'month') {
      const targetMonth = this.activeMonth || '2026-11';
      const [yearStr, monthNumStr] = targetMonth.split('-');
      const year = parseInt(yearStr, 10);
      const month = parseInt(monthNumStr, 10);
      const daysInMonth = new Date(year, month, 0).getDate();
      startStr = `${targetMonth}-01`;
      endStr = `${targetMonth}-${String(daysInMonth).padStart(2, '0')}`;
    }

    if (!startStr) startStr = '2026-11-01';
    if (!endStr) endStr = '2026-11-30';
    if (startStr > endStr) {
      const temp = startStr;
      startStr = endStr;
      endStr = temp;
    }

    const daConfig = this.getDAConfig();
    const standardRate = daConfig.currentRate || 120;
    const overrides = this.getDutyOverrides();
    const lastPaidDate = this.getLastPaidDate();

    // Cross-reference data
    const daybookEntries = typeof DayBookManager !== 'undefined' ? DayBookManager.getDaybookEntries() : [];
    const conveyanceLogs = typeof ConveyanceManager !== 'undefined' ? ConveyanceManager.getConveyanceLogs() : [];

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const daysList = [];

    let totalDaysCount = 0;
    let workingDaysCount = 0;
    let fridayCount = 0;
    let specialDutyCount = 0;
    let leaveCount = 0;
    let totalBillAmount = 0;

    let paidDaysCount = 0;
    let paidAmount = 0;
    let remainingDaysCount = 0;
    let remainingAmount = 0;

    const cur = new Date(startStr + 'T12:00:00');
    const end = new Date(endStr + 'T12:00:00');

    while (cur <= end) {
      totalDaysCount++;
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${d}`;
      const dayOfWeek = cur.getDay();
      const isFriday = dayOfWeek === 5;
      const dayName = dayNames[dayOfWeek];

      const override = overrides[dateStr];

      let isWorkingDay = false;
      let isSpecialDuty = false;
      let isLeave = false;
      let rate = standardRate;
      let remark = '';

      if (override) {
        if (override.status === 'duty') {
          isWorkingDay = true;
          isSpecialDuty = true;
          rate = override.rate !== null && override.rate !== undefined ? override.rate : standardRate;
          remark = override.remark || (isFriday ? 'Special Friday Duty' : 'Special Duty');
        } else if (override.status === 'off') {
          isWorkingDay = false;
          isLeave = true;
          rate = 0;
          remark = override.remark || 'Leave / Holiday';
        }
      } else {
        if (isFriday) {
          isWorkingDay = false;
          rate = 0;
          remark = 'Friday (Weekly Off)';
        } else {
          isWorkingDay = true;
          rate = standardRate;
          remark = 'Standard Working Day';
        }
      }

      const hasDaybook = daybookEntries.some(e => e.date === dateStr);
      const hasConveyance = conveyanceLogs.some(c => c.date === dateStr);
      const dayAmount = isWorkingDay ? rate : 0;

      totalBillAmount += dayAmount;
      if (isFriday && !isSpecialDuty) fridayCount++;
      if (isSpecialDuty) specialDutyCount++;
      if (isLeave) leaveCount++;
      if (isWorkingDay) workingDaysCount++;

      // Payment Status based on Last Paid Date
      let isPaid = false;
      let isRemaining = false;

      if (isWorkingDay) {
        if (lastPaidDate && dateStr <= lastPaidDate) {
          isPaid = true;
          paidDaysCount++;
          paidAmount += dayAmount;
        } else {
          isRemaining = true;
          remainingDaysCount++;
          remainingAmount += dayAmount;
        }
      }

      daysList.push({
        date: dateStr,
        dayNum: parseInt(d, 10),
        dayName,
        dayOfWeek,
        isFriday,
        isWorkingDay,
        isSpecialDuty,
        isLeave,
        isPaid,
        isRemaining,
        hasActivity: (hasDaybook || hasConveyance),
        rate,
        amount: dayAmount,
        remark,
        isOverridden: !!override
      });

      cur.setDate(cur.getDate() + 1);
    }

    // Office monetary payments in date range
    const allPayments = this.getDAPayments();
    const paymentsInRange = allPayments.filter(p => {
      if (p.paymentDate >= startStr && p.paymentDate <= endStr) return true;
      if (this.filterMode === 'month' && p.month === this.activeMonth) return true;
      return false;
    });

    let officeLoggedPaymentTotal = 0;
    paymentsInRange.forEach(p => {
      officeLoggedPaymentTotal += (parseFloat(p.amount) || 0);
    });

    return {
      filterMode: this.filterMode,
      startDate: startStr,
      endDate: endStr,
      activeMonth: this.activeMonth,
      periodLabel: `${formatDate(startStr)} to ${formatDate(endStr)}`,
      standardRate,
      lastPaidDate,
      totalDays: totalDaysCount,
      workingDaysCount,
      fridayCount,
      specialDutyCount,
      leaveCount,
      totalBillAmount,
      paidDaysCount,
      paidAmount,
      remainingDaysCount,
      remainingAmount,
      officeLoggedPaymentTotal,
      paymentsInRange,
      daysList
    };
  },

  populateMonthDropdown() {
    if (typeof document === 'undefined') return;
    const select = document.getElementById('daMonthSelect');
    if (!select) return;

    const months = [];
    const now = new Date();
    for (let i = -8; i <= 4; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
      months.push({ val, label });
    }

    select.innerHTML = months.map(m => `
      <option value="${m.val}" ${m.val === this.activeMonth ? 'selected' : ''}>
        ${m.label}
      </option>
    `).join('');
  },

  changeMonth(delta) {
    if (!this.activeMonth) {
      const now = new Date();
      this.activeMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }
    const [y, m] = this.activeMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    this.activeMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    this.startDate = `${this.activeMonth}-01`;
    this.endDate = `${this.activeMonth}-${String(lastDay).padStart(2, '0')}`;
    this.filterMode = 'month';
    this.populateMonthDropdown();
    this.renderDABillTab();
  },

  renderDABillTab() {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('daBillTab');
    if (!container) return;

    this.populateMonthDropdown();
    const sched = this.getSchedule();

    // Toggle Month vs Range toolbars
    const monthControlGroup = document.getElementById('daMonthControlGroup');
    const rangeControlGroup = document.getElementById('daRangeControlGroup');
    const modeMonthBtn = document.getElementById('daModeMonthBtn');
    const modeRangeBtn = document.getElementById('daModeRangeBtn');

    if (monthControlGroup && rangeControlGroup) {
      if (sched.filterMode === 'month') {
        monthControlGroup.style.display = 'flex';
        rangeControlGroup.style.display = 'none';
        if (modeMonthBtn) {
          modeMonthBtn.classList.add('btn-primary');
          modeMonthBtn.classList.remove('btn-secondary');
        }
        if (modeRangeBtn) {
          modeRangeBtn.classList.add('btn-secondary');
          modeRangeBtn.classList.remove('btn-primary');
        }
      } else {
        monthControlGroup.style.display = 'none';
        rangeControlGroup.style.display = 'flex';
        if (modeRangeBtn) {
          modeRangeBtn.classList.add('btn-primary');
          modeRangeBtn.classList.remove('btn-secondary');
        }
        if (modeMonthBtn) {
          modeMonthBtn.classList.add('btn-secondary');
          modeMonthBtn.classList.remove('btn-primary');
        }
      }
    }

    // Set input values
    const startInput = document.getElementById('daStartDateInput');
    const endInput = document.getElementById('daEndDateInput');
    const lastPaidInput = document.getElementById('daLastPaidDateInput');

    if (startInput) startInput.value = sched.startDate;
    if (endInput) endInput.value = sched.endDate;
    if (lastPaidInput) lastPaidInput.value = sched.lastPaidDate || '';

    // Render Auto-Calculation Banner
    const autoCalcBanner = document.getElementById('daAutoCalcBanner');
    if (autoCalcBanner) {
      if (sched.lastPaidDate) {
        autoCalcBanner.style.background = 'linear-gradient(135deg, rgba(16, 185, 129, 0.12) 0%, rgba(225, 29, 72, 0.12) 100%)';
        autoCalcBanner.style.borderColor = 'rgba(16, 185, 129, 0.4)';
        autoCalcBanner.innerHTML = `
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <div style="background: rgba(16, 185, 129, 0.2); color: #10b981; width: 44px; height: 44px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.4rem;">
              <i class="ri-calculator-line"></i>
            </div>
            <div>
              <div style="font-weight: 800; font-size: 0.98rem; color: var(--text-main);">
                Office Paid Up To: <span style="color: #10b981;">${formatDate(sched.lastPaidDate)}</span>
                <span style="font-size: 0.82rem; font-weight: 600; color: var(--text-muted); margin-left: 0.4rem;">(${sched.paidDaysCount} Days Paid = ${formatBDT(sched.paidAmount)})</span>
              </div>
              <div style="font-size: 0.82rem; color: var(--text-muted); margin-top: 2px;">
                📅 Filter Range: <strong>${sched.periodLabel}</strong> (${sched.workingDaysCount} Total Duty Days)
              </div>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 1.25rem;">
            <div style="text-align: right;">
              <div style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.5px; color: #f43f5e; font-weight: 800;">
                <i class="ri-error-warning-fill"></i> Remaining Money to Receive
              </div>
              <div style="font-size: 1.45rem; font-weight: 900; color: #f43f5e; line-height: 1.1;">
                ${formatBDT(sched.remainingAmount)}
              </div>
              <div style="font-size: 0.8rem; font-weight: 700; color: var(--warning);">
                ${sched.remainingDaysCount} Days Unpaid (After ${formatDate(sched.lastPaidDate)})
              </div>
            </div>
            <button class="btn btn-sm btn-secondary" onclick="DAManager.clearLastPaidDate()" style="font-size: 0.75rem;" title="Reset last paid date calculation">
              <i class="ri-restart-line"></i> Reset
            </button>
          </div>
        `;
      } else {
        autoCalcBanner.style.background = 'rgba(2, 132, 199, 0.08)';
        autoCalcBanner.style.borderColor = 'rgba(2, 132, 199, 0.3)';
        autoCalcBanner.innerHTML = `
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <div style="background: rgba(2, 132, 199, 0.2); color: var(--primary); width: 44px; height: 44px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.4rem;">
              <i class="ri-information-line"></i>
            </div>
            <div>
              <div style="font-weight: 800; font-size: 0.95rem; color: var(--text-main);">
                Set "Office Last Paid Date" Above for Instant Auto-Calculation
              </div>
              <div style="font-size: 0.82rem; color: var(--text-muted); margin-top: 2px;">
                Enter the date office last reimbursed your DA bill. The system will automatically calculate how much money remains due to receive!
              </div>
            </div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Total Claimable</div>
            <div style="font-size: 1.35rem; font-weight: 800; color: var(--primary);">${formatBDT(sched.totalBillAmount)}</div>
            <div style="font-size: 0.78rem; color: var(--text-muted);">${sched.workingDaysCount} Working Days</div>
          </div>
        `;
      }
    }

    // Update Ticker Metrics
    const totalClaimElem = document.getElementById('daMetricTotalClaim');
    const workingDaysElem = document.getElementById('daMetricWorkingDays');
    const officePaidElem = document.getElementById('daMetricOfficePaid');
    const lastPaidDateElem = document.getElementById('daMetricLastPaidDate');
    const dueFromOfficeElem = document.getElementById('daMetricDueFromOffice');
    const rateBadgeElem = document.getElementById('daMetricCurrentRateBadge');

    if (totalClaimElem) totalClaimElem.innerText = formatBDT(sched.totalBillAmount);
    if (workingDaysElem) workingDaysElem.innerText = `${sched.workingDaysCount} Working Days`;

    if (officePaidElem) {
      const displayPaid = sched.lastPaidDate ? sched.paidAmount : sched.officeLoggedPaymentTotal;
      officePaidElem.innerText = formatBDT(displayPaid);
    }

    if (lastPaidDateElem) {
      if (sched.lastPaidDate) {
        lastPaidDateElem.innerText = `Paid up to: ${formatDate(sched.lastPaidDate)} (${sched.paidDaysCount} Days)`;
        lastPaidDateElem.style.color = '#10b981';
      } else {
        lastPaidDateElem.innerText = 'No paid date set yet';
        lastPaidDateElem.style.color = 'var(--text-muted)';
      }
    }

    if (dueFromOfficeElem) {
      const displayDue = sched.lastPaidDate ? sched.remainingAmount : sched.totalBillAmount;
      dueFromOfficeElem.innerText = formatBDT(displayDue);
      dueFromOfficeElem.style.color = displayDue > 0 ? '#f43f5e' : '#10b981';

      const dueSubtitle = document.getElementById('daMetricDueSubtitle');
      if (dueSubtitle) {
        dueSubtitle.innerText = sched.lastPaidDate 
          ? `${sched.remainingDaysCount} Days Remaining to Receive` 
          : 'Pending Office Settlement';
      }
    }

    if (rateBadgeElem) rateBadgeElem.innerText = `Active Rate: ৳${sched.standardRate}/Day`;

    this.renderTableOnly();

    // Render Office Payments List
    const paymentsListElem = document.getElementById('daOfficePaymentsContainer');
    if (paymentsListElem) {
      if (sched.paymentsInRange.length === 0) {
        paymentsListElem.innerHTML = `
          <div style="font-size: 0.82rem; color: var(--text-muted); font-style: italic; padding: 0.5rem 0;">
            No office reimbursement vouchers recorded for this period yet.
          </div>
        `;
      } else {
        paymentsListElem.innerHTML = sched.paymentsInRange.map(p => `
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.4rem 0; border-bottom: 1px dashed rgba(255,255,255,0.08); font-size: 0.84rem;">
            <div>
              <span style="font-weight: 700; color: var(--success); margin-right: 0.4rem;">+${formatBDT(p.amount)}</span>
              <span style="color: var(--text-muted); margin-right: 0.4rem;">(${p.method})</span>
              <span style="font-weight: 600; color: var(--text-main);">${formatDate(p.paymentDate)}</span>
              ${p.remark ? `<span style="color: #94a3b8; font-style: italic; margin-left: 0.3rem;">- ${p.remark}</span>` : ''}
            </div>
            <button class="btn btn-danger btn-sm" onclick="DAManager.deleteDAPayment('${p.id}')" style="padding: 0.15rem 0.4rem; font-size: 0.72rem;" title="Delete this payment entry">
              <i class="ri-delete-bin-line"></i>
            </button>
          </div>
        `).join('');
      }
    }

    // Render Rate Change History
    const rateHistoryTbody = document.getElementById('daRateHistoryTableBody');
    if (rateHistoryTbody) {
      const cfg = this.getDAConfig();
      rateHistoryTbody.innerHTML = cfg.rateHistory.map((h, i) => `
        <tr>
          <td>${i + 1}</td>
          <td><strong style="color: var(--primary);">${formatBDT(h.rate)} / Day</strong></td>
          <td>${formatDate(h.effectiveDate)}</td>
          <td>${formatDate(h.changedDate)}</td>
          <td>${h.changedBy || 'nazmul'}</td>
          <td><em>${h.note || '-'}</em></td>
        </tr>
      `).join('');
    }
  },

  renderTableOnly() {
    if (typeof document === 'undefined') return;
    const tbody = document.getElementById('daDaysTableBody');
    if (!tbody) return;

    const sched = this.getSchedule();
    const filter = this.statusFilter || 'all';
    const query = this.searchTerm || '';

    let filtered = sched.daysList.filter(d => {
      // Status filter
      if (filter === 'remaining' && (!d.isWorkingDay || !d.isRemaining)) return false;
      if (filter === 'paid' && (!d.isWorkingDay || !d.isPaid)) return false;
      if (filter === 'working' && !d.isWorkingDay) return false;
      if (filter === 'off' && d.isWorkingDay) return false;

      // Search filter
      if (query) {
        const matchesDate = d.date.includes(query) || formatDate(d.date).toLowerCase().includes(query);
        const matchesDay = d.dayName.toLowerCase().includes(query);
        const matchesRemark = (d.remark || '').toLowerCase().includes(query);
        if (!matchesDate && !matchesDay && !matchesRemark) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" style="text-align: center; padding: 2rem; color: var(--text-muted);">
            <i class="ri-search-line" style="font-size: 1.5rem; display: block; margin-bottom: 0.5rem;"></i>
            No records match the current filter or date range.
          </td>
        </tr>
      `;
      this.updateTableFooter(0, 0, 0, 0);
      return;
    }

    let fTotalClaim = 0;
    let fPaidClaim = 0;
    let fRemainingClaim = 0;
    let fWorkingCount = 0;

    tbody.innerHTML = filtered.map((d, index) => {
      if (d.isWorkingDay) {
        fWorkingCount++;
        fTotalClaim += d.amount;
        if (d.isPaid) fPaidClaim += d.amount;
        if (d.isRemaining) fRemainingClaim += d.amount;
      }

      let dutyBadge = '';
      let rowBg = '';

      if (d.isSpecialDuty) {
        dutyBadge = '<span class="badge" style="background: #0284c7; color: white;"><i class="ri-flashlight-line"></i> Special Duty</span>';
        rowBg = 'background: rgba(2, 132, 199, 0.08);';
      } else if (d.isLeave) {
        dutyBadge = '<span class="badge" style="background: #f59e0b; color: white;"><i class="ri-pause-circle-line"></i> Leave / Off</span>';
        rowBg = 'background: rgba(245, 158, 11, 0.06);';
      } else if (d.isFriday) {
        dutyBadge = '<span class="badge" style="background: rgba(255,255,255,0.08); color: var(--text-muted);"><i class="ri-sun-line"></i> Friday Off</span>';
        rowBg = 'background: rgba(0,0,0,0.1); opacity: 0.85;';
      } else {
        dutyBadge = '<span class="badge badge-success"><i class="ri-check-line"></i> Standard Working</span>';
      }

      // Payment Status Badge
      let paymentBadge = '';
      if (!d.isWorkingDay) {
        paymentBadge = '<span style="font-size: 0.75rem; color: var(--text-muted);">-</span>';
      } else if (d.isPaid) {
        paymentBadge = '<span class="badge" style="background: rgba(16, 185, 129, 0.18); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.35);"><i class="ri-checkbox-circle-fill"></i> Office Paid</span>';
      } else {
        paymentBadge = '<span class="badge" style="background: rgba(225, 29, 72, 0.18); color: #f43f5e; border: 1px solid rgba(225, 29, 72, 0.35); font-weight: 700;"><i class="ri-time-fill"></i> Remaining to Receive</span>';
      }

      const activityHint = d.hasActivity 
        ? `<span title="Activity found in Daybook or Conveyance" style="font-size: 0.72rem; color: var(--primary); font-weight: 600; margin-left: 0.35rem;"><i class="ri-footprint-line"></i> Active</span>` 
        : '';

      let actionBtn = '';
      if (d.isFriday && !d.isSpecialDuty) {
        actionBtn = `
          <button class="btn btn-primary btn-sm" onclick="DAManager.toggleDayDuty('${d.date}')" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" title="Mark Friday as a Special Duty working day to claim DA allowance">
            <i class="ri-add-line"></i> + Duty (৳${sched.standardRate})
          </button>
        `;
      } else if (d.isSpecialDuty) {
        actionBtn = `
          <button class="btn btn-secondary btn-sm" onclick="DAManager.toggleDayDuty('${d.date}')" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" title="Reset back to standard Weekly Off">
            <i class="ri-restart-line"></i> Reset Off
          </button>
        `;
      } else if (d.isLeave) {
        actionBtn = `
          <button class="btn btn-success btn-sm" onclick="DAManager.toggleDayDuty('${d.date}')" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" title="Restore to Working Day">
            <i class="ri-check-line"></i> Restore Duty
          </button>
        `;
      } else {
        actionBtn = `
          <button class="btn btn-secondary btn-sm" onclick="DAManager.toggleDayDuty('${d.date}')" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" title="Mark as Leave or Off day">
            <i class="ri-close-line"></i> Mark Off
          </button>
        `;
      }

      return `
        <tr style="${rowBg}">
          <td style="text-align: center; color: var(--text-muted); font-size: 0.8rem;">${index + 1}</td>
          <td>
            <strong style="color: var(--text-main); font-size: 0.92rem;">${formatDate(d.date)}</strong>
            ${activityHint}
          </td>
          <td>
            <span style="font-weight: 600; color: ${d.isFriday ? 'var(--warning)' : 'var(--text-muted)'};">
              ${d.dayName}
            </span>
          </td>
          <td>${dutyBadge}</td>
          <td style="text-align: right; font-weight: 600; color: var(--text-muted);">
            ${d.isWorkingDay ? formatBDT(d.rate) : '৳0.00'}
          </td>
          <td style="text-align: right; font-weight: 800; color: ${d.amount > 0 ? 'var(--success)' : 'var(--text-muted)'}; font-size: 0.98rem;">
            ${formatBDT(d.amount)}
          </td>
          <td style="text-align: center;">${paymentBadge}</td>
          <td>
            <span style="font-size: 0.82rem; color: var(--text-muted); font-style: italic;">
              ${d.remark}
            </span>
          </td>
          <td style="text-align: right; white-space: nowrap;">
            ${actionBtn}
          </td>
        </tr>
      `;
    }).join('');

    this.updateTableFooter(fWorkingCount, fTotalClaim, fPaidClaim, fRemainingClaim);
  },

  updateTableFooter(workingCount, totalClaim, paidClaim, remainingClaim) {
    const tfoot = document.getElementById('daDaysTableFoot');
    if (!tfoot) return;
    tfoot.innerHTML = `
      <tr style="background: rgba(0,0,0,0.2); font-weight: 800; border-top: 2px solid var(--border-color);">
        <td colspan="4" style="text-align: left; padding: 0.75rem 1rem;">
          Total Filtered: <span style="color: var(--primary);">${workingCount} Working Days</span>
        </td>
        <td style="text-align: right; color: var(--text-muted);">Total:</td>
        <td style="text-align: right; color: var(--success); font-size: 1.05rem;">${formatBDT(totalClaim)}</td>
        <td style="text-align: center;">
          <span style="color: #10b981; font-size: 0.8rem;">Paid: ${formatBDT(paidClaim)}</span><br>
          <span style="color: #f43f5e; font-size: 0.85rem; font-weight: 900;">Due: ${formatBDT(remainingClaim)}</span>
        </td>
        <td colspan="2" style="text-align: right; color: #f43f5e;">
          Remaining to Receive: <strong>${formatBDT(remainingClaim)}</strong>
        </td>
      </tr>
    `;
  },

  // Modal: Change DA Rate
  openChangeRateModal() {
    const cfg = this.getDAConfig();
    const currentRateInput = document.getElementById('daModalCurrentRate');
    const newRateInput = document.getElementById('daModalNewRate');
    const effDateInput = document.getElementById('daModalEffDate');
    const noteInput = document.getElementById('daModalNote');

    if (currentRateInput) currentRateInput.value = cfg.currentRate;
    if (newRateInput) newRateInput.value = cfg.currentRate;
    if (effDateInput) effDateInput.value = new Date().toISOString().split('T')[0];
    if (noteInput) noteInput.value = '';

    openModal('daRateChangeModal');
  },

  handleSaveDARateSubmit(e) {
    if (e) e.preventDefault();
    const newRate = document.getElementById('daModalNewRate')?.value;
    const effDate = document.getElementById('daModalEffDate')?.value;
    const note = document.getElementById('daModalNote')?.value;

    if (this.updateDARate(newRate, effDate, note)) {
      closeModal('daRateChangeModal');
      alert(`✓ Daily Allowance rate updated to ৳${newRate} per working day successfully!`);
    }
  },

  // Modal: Record Office Payment
  openOfficePaymentModal() {
    const sched = this.getSchedule();
    const monthInput = document.getElementById('daPayModalMonth');
    const amountInput = document.getElementById('daPayModalAmount');
    const dateInput = document.getElementById('daPayModalDate');
    const remarkInput = document.getElementById('daPayModalRemark');

    const suggestedAmount = sched.lastPaidDate ? sched.remainingAmount : sched.totalBillAmount;

    if (monthInput) monthInput.value = sched.filterMode === 'month' ? sched.activeMonth : `${sched.startDate} to ${sched.endDate}`;
    if (amountInput) amountInput.value = suggestedAmount > 0 ? suggestedAmount.toFixed(2) : '0.00';
    if (dateInput) dateInput.value = new Date().toISOString().split('T')[0];
    if (remarkInput) remarkInput.value = `DA Reimbursement for ${sched.periodLabel}`;

    openModal('daOfficePaymentModal');
  },

  handleSaveOfficePaymentSubmit(e) {
    if (e) e.preventDefault();
    const month = document.getElementById('daPayModalMonth')?.value || this.activeMonth;
    const amount = parseFloat(document.getElementById('daPayModalAmount')?.value) || 0;
    const paymentDate = document.getElementById('daPayModalDate')?.value || new Date().toISOString().split('T')[0];
    const method = document.getElementById('daPayModalMethod')?.value || 'Bank Transfer';
    const remark = document.getElementById('daPayModalRemark')?.value || '';

    if (amount <= 0) {
      alert('Please enter a valid payment amount received from office.');
      return;
    }

    this.logDAPayment({ month, paymentDate, amount, method, remark });
    closeModal('daOfficePaymentModal');
    alert(`✓ Office payment of ${formatBDT(amount)} recorded successfully!`);
  },

  markFullMonthSettled() {
    const sched = this.getSchedule();
    const due = sched.lastPaidDate ? sched.remainingAmount : sched.totalBillAmount;

    if (due <= 0) {
      alert(`All DA claims in this period are already fully settled!`);
      return;
    }

    if (confirm(`Confirm marking remaining DA balance of ${formatBDT(due)} for ${sched.periodLabel} as paid by office up to ${sched.endDate}?`)) {
      this.logDAPayment({
        month: sched.activeMonth,
        paymentDate: sched.endDate,
        amount: due,
        method: 'Bank Transfer',
        remark: `Full period settlement up to ${sched.endDate}`
      });
      this.setLastPaidDate(sched.endDate);
      alert(`✓ Full DA bill up to ${sched.endDate} (${formatBDT(due)}) marked as received from office!`);
    }
  },

  // Modal: Add Special Duty Date
  openSpecialDutyModal() {
    const cfg = this.getDAConfig();
    const dateInput = document.getElementById('daSpecialDate');
    const rateInput = document.getElementById('daSpecialRate');
    const remarkInput = document.getElementById('daSpecialRemark');

    if (dateInput) dateInput.value = new Date().toISOString().split('T')[0];
    if (rateInput) rateInput.value = cfg.currentRate;
    if (remarkInput) remarkInput.value = 'Friday Emergency Duty';

    openModal('daSpecialDutyModal');
  },

  handleSaveSpecialDutySubmit(e) {
    if (e) e.preventDefault();
    const dateStr = document.getElementById('daSpecialDate')?.value;
    const rate = parseFloat(document.getElementById('daSpecialRate')?.value) || this.getDAConfig().currentRate;
    const remark = document.getElementById('daSpecialRemark')?.value || 'Special Duty';

    if (!dateStr) {
      alert('Please select date for special duty.');
      return;
    }

    this.setDutyOverride(dateStr, 'duty', rate, remark);
    closeModal('daSpecialDutyModal');
    alert(`✓ Special duty on ${dateStr} added with DA allowance of ${formatBDT(rate)}!`);
  },

  // Formal Printable DA Statement & Claim Sheet
  openPrintVoucherModal() {
    const sched = this.getSchedule();
    const modalBody = document.getElementById('daVoucherModalBody');
    if (!modalBody) return;

    const workingDaysList = sched.daysList.filter(d => d.isWorkingDay);

    const rowsHtml = workingDaysList.map((d, idx) => `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td><strong>${formatDate(d.date)}</strong> (${d.dayName})</td>
        <td>
          <span style="font-weight: 600; color: ${d.isSpecialDuty ? '#0284c7' : '#0f172a'};">
            ${d.remark}
          </span>
        </td>
        <td style="text-align: right;">${formatBDT(d.rate)}</td>
        <td style="text-align: right; font-weight: 700; color: #059669;">${formatBDT(d.amount)}</td>
        <td style="text-align: center;">
          ${d.isPaid 
            ? '<span style="color: #059669; font-weight: 700;">Office Paid</span>' 
            : '<span style="color: #dc2626; font-weight: 800;">REMAINING DUE</span>'}
        </td>
      </tr>
    `).join('');

    const voucherHtml = `
      <div class="daybook-report-container" style="background: white; color: #0f172a; padding: 2.5rem; border-radius: 8px;">
        
        <!-- Header -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0284c7; padding-bottom: 1rem; margin-bottom: 1.5rem;">
          <div>
            <h1 style="font-size: 1.8rem; font-weight: 900; color: #0f172a; margin: 0;">JAGO CORPORATION PLC</h1>
            <p style="font-size: 0.9rem; color: #0284c7; font-weight: 700; margin: 0.2rem 0 0 0;">Sales & Marketing Division</p>
            <p style="font-size: 0.82rem; color: #475569; margin: 0.1rem 0 0 0;">Employee: <strong>Md Nazmul Hasan</strong> | Senior Sales & Marketing Executive</p>
          </div>
          <div style="text-align: right;">
            <h2 style="font-size: 1.4rem; font-weight: 800; color: #0284c7; margin: 0; text-transform: uppercase;">DAILY ALLOWANCE (DA) CLAIM</h2>
            <p style="font-size: 0.95rem; font-weight: 700; color: #0f172a; margin-top: 0.3rem;">Period: <span style="color: #0284c7;">${sched.periodLabel}</span></p>
            <p style="font-size: 0.82rem; color: #475569; margin: 0.2rem 0 0 0;">Print Date: ${formatDate(new Date().toISOString().split('T')[0])}</p>
          </div>
        </div>

        <!-- Month Summary Box -->
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 1.25rem; margin-bottom: 1.5rem; display: grid; grid-template-columns: repeat(4, 1fr); gap: 1rem; text-align: center;">
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: #64748b; font-weight: 700;">Working Days</div>
            <div style="font-size: 1.2rem; font-weight: 800; color: #0f172a;">${sched.workingDaysCount} Days</div>
            <div style="font-size: 0.72rem; color: #64748b;">(Excl. ${sched.fridayCount} Fridays)</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: #64748b; font-weight: 700;">DA Daily Rate</div>
            <div style="font-size: 1.2rem; font-weight: 800; color: #0284c7;">৳ ${sched.standardRate} / Day</div>
            <div style="font-size: 0.72rem; color: #64748b;">Standard Allowance</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: #64748b; font-weight: 700;">Total Claim Amount</div>
            <div style="font-size: 1.25rem; font-weight: 900; color: #059669;">${formatBDT(sched.totalBillAmount)}</div>
            <div style="font-size: 0.72rem; color: #059669; font-weight: 600;">Earned Allowance</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: #64748b; font-weight: 700;">Remaining to Receive</div>
            <div style="font-size: 1.25rem; font-weight: 900; color: ${sched.remainingAmount > 0 ? '#dc2626' : '#059669'};">
              ${formatBDT(sched.remainingAmount)}
            </div>
            <div style="font-size: 0.72rem; color: #64748b;">
              ${sched.lastPaidDate ? `Paid up to ${formatDate(sched.lastPaidDate)} (${sched.paidDaysCount} d)` : 'Unpaid from office'}
            </div>
          </div>
        </div>

        <!-- Table of Claimed Days -->
        <table class="excel-table" style="width: 100%; margin-bottom: 1.5rem; font-size: 0.88rem;">
          <thead>
            <tr style="background: #0284c7; color: white;">
              <th style="width: 6%; text-align: center;">#</th>
              <th style="width: 24%;">Date & Day</th>
              <th style="width: 32%;">Duty Type & Nature of Work</th>
              <th style="width: 12%; text-align: right;">Rate (৳)</th>
              <th style="width: 13%; text-align: right;">Claim (৳)</th>
              <th style="width: 13%; text-align: center;">Payment Status</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr style="background: #f1f5f9; font-weight: 800;">
              <td colspan="4" style="text-align: right; padding: 0.6rem;">Total Claimed Allowance (${sched.workingDaysCount} Working Days):</td>
              <td style="text-align: right; color: #059669; font-size: 1.05rem;">${formatBDT(sched.totalBillAmount)}</td>
              <td></td>
            </tr>
            <tr style="background: #f8fafc; font-weight: 800;">
              <td colspan="4" style="text-align: right; padding: 0.6rem; color: #059669;">Office Paid Up To ${sched.lastPaidDate ? formatDate(sched.lastPaidDate) : 'N/A'} (${sched.paidDaysCount} Days):</td>
              <td style="text-align: right; color: #059669;">${formatBDT(sched.paidAmount)}</td>
              <td></td>
            </tr>
            <tr style="background: #fee2e2; font-weight: 900;">
              <td colspan="4" style="text-align: right; padding: 0.7rem; color: #dc2626; font-size: 1rem;">NET REMAINING BALANCE TO RECEIVE (${sched.remainingDaysCount} Days):</td>
              <td style="text-align: right; color: #dc2626; font-size: 1.15rem;">${formatBDT(sched.remainingAmount)}</td>
              <td style="text-align: center; color: #dc2626; font-size: 0.85rem;">DUE FROM OFFICE</td>
            </tr>
          </tfoot>
        </table>

        <!-- Signatures -->
        <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 3.5rem; padding-top: 1rem;">
          <div style="text-align: center; width: 220px; border-top: 1.5px solid #94a3b8; padding-top: 0.4rem;">
            <p style="font-weight: 700; margin: 0; color: #0f172a; font-size: 0.85rem;">Md Nazmul Hasan</p>
            <p style="margin: 0; font-size: 0.75rem; color: #64748b;">Executive Claimant</p>
          </div>
          <div style="text-align: center; width: 220px; border-top: 1.5px solid #94a3b8; padding-top: 0.4rem;">
            <p style="font-weight: 700; margin: 0; color: #0f172a; font-size: 0.85rem;">Manager / In-Charge</p>
            <p style="margin: 0; font-size: 0.75rem; color: #64748b;">Verified By</p>
          </div>
          <div style="text-align: center; width: 220px; border-top: 1.5px solid #94a3b8; padding-top: 0.4rem;">
            <p style="font-weight: 700; margin: 0; color: #0f172a; font-size: 0.85rem;">Accounts Department</p>
            <p style="margin: 0; font-size: 0.75rem; color: #64748b;">Approved & Settled By</p>
          </div>
        </div>

      </div>
    `;

    modalBody.innerHTML = voucherHtml;
    openModal('daVoucherModal');
  },

  downloadDAPDF() {
    this.openPrintVoucherModal();
    setTimeout(() => {
      const element = document.getElementById('daVoucherModalBody');
      if (!element) return;
      const sched = this.getSchedule();
      const periodClean = sched.filterMode === 'month' ? sched.activeMonth : `${sched.startDate}_to_${sched.endDate}`;
      const opt = {
        margin: [10, 10, 10, 10],
        filename: `Jago_DA_Bill_Claim_${periodClean}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };
      if (typeof html2pdf !== 'undefined') {
        html2pdf().set(opt).from(element).save();
      } else {
        window.print();
      }
    }, 400);
  }
};
