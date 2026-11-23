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
  activeMonth: null, // e.g. '2026-11'

  init() {
    if (!this.activeMonth) {
      const now = new Date();
      const yr = now.getFullYear();
      const mo = String(now.getMonth() + 1).padStart(2, '0');
      this.activeMonth = `${yr}-${mo}`;
    }
    this.bindEvents();
  },

  bindEvents() {
    const monthSelect = document.getElementById('daMonthSelect');
    if (monthSelect) {
      monthSelect.addEventListener('change', (e) => {
        this.activeMonth = e.target.value;
        this.renderDABillTab();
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
        // Friday default was off -> toggle to special duty
        this.setDutyOverride(dateStr, 'duty', null, 'Special Friday Duty');
      } else {
        // Weekday default was duty -> toggle to leave/off
        this.setDutyOverride(dateStr, 'off', 0, 'Leave / Holiday');
      }
    } else {
      // If already overridden, restore to standard
      this.setDutyOverride(dateStr, 'standard');
    }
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

    this.renderDABillTab();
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

  // Compute month schedule & allowance figures
  getMonthSchedule(monthStr = null) {
    const targetMonth = monthStr || this.activeMonth || '2026-11';
    const [yearStr, monthNumStr] = targetMonth.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthNumStr, 10);

    const daConfig = this.getDAConfig();
    const standardRate = daConfig.currentRate || 120;
    const overrides = this.getDutyOverrides();
    const payments = this.getDAPayments().filter(p => p.month === targetMonth);

    // Get Daybook & Conveyance entries for cross-reference hints
    const daybookEntries = DayBookManager.getDaybookEntries();
    const conveyanceLogs = typeof ConveyanceManager !== 'undefined' ? ConveyanceManager.getConveyanceLogs() : [];

    const daysInMonth = new Date(year, month, 0).getDate();
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const daysList = [];

    let workingDaysCount = 0;
    let fridayCount = 0;
    let specialDutyCount = 0;
    let leaveCount = 0;
    let totalBillAmount = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dayPadded = String(day).padStart(2, '0');
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${dayPadded}`;
      const dObj = new Date(year, month - 1, day, 12, 0, 0);
      const dayOfWeek = dObj.getDay();
      const isFriday = dayOfWeek === 5;
      const dayName = dayNames[dayOfWeek];

      const override = overrides[dateStr];

      let isWorkingDay = false;
      let isSpecialDuty = false;
      let isLeave = false;
      let rate = 0;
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

      // Check if actual activity was logged in Daybook or Conveyance
      const hasDaybook = daybookEntries.some(e => e.date === dateStr);
      const hasConveyance = conveyanceLogs.some(c => c.date === dateStr);

      const dayAmount = isWorkingDay ? rate : 0;
      totalBillAmount += dayAmount;

      if (isFriday && !isSpecialDuty) fridayCount++;
      if (isSpecialDuty) specialDutyCount++;
      if (isLeave) leaveCount++;
      if (isWorkingDay) workingDaysCount++;

      daysList.push({
        date: dateStr,
        dayNum: day,
        dayName,
        dayOfWeek,
        isFriday,
        isWorkingDay,
        isSpecialDuty,
        isLeave,
        hasActivity: (hasDaybook || hasConveyance),
        rate,
        amount: dayAmount,
        remark,
        isOverridden: !!override
      });
    }

    // Calculate office reimbursement metrics
    let officePaidAmount = 0;
    let lastPaidDate = null;

    payments.forEach(p => {
      officePaidAmount += (parseFloat(p.amount) || 0);
      if (!lastPaidDate || p.paymentDate > lastPaidDate) {
        lastPaidDate = p.paymentDate;
      }
    });

    const dueFromOffice = Math.max(0, totalBillAmount - officePaidAmount);
    let settlementStatus = 'unpaid';
    if (dueFromOffice <= 0.01 && totalBillAmount > 0) {
      settlementStatus = 'paid';
    } else if (officePaidAmount > 0) {
      settlementStatus = 'partial';
    }

    return {
      month: targetMonth,
      monthName: new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }),
      standardRate,
      totalDays: daysInMonth,
      workingDaysCount,
      fridayCount,
      specialDutyCount,
      leaveCount,
      totalBillAmount,
      officePaidAmount,
      lastPaidDate,
      dueFromOffice,
      settlementStatus,
      payments,
      daysList
    };
  },

  populateMonthDropdown() {
    if (typeof document === 'undefined') return;
    const select = document.getElementById('daMonthSelect');
    if (!select) return;

    const months = [];
    const now = new Date();
    // Generate 12 months (past 6 months + current + next 5 months)
    for (let i = -6; i <= 3; i++) {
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
    if (!this.activeMonth) this.activeMonth = '2026-11';
    const [y, m] = this.activeMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    this.activeMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    this.populateMonthDropdown();
    this.renderDABillTab();
  },

  renderDABillTab() {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('daBillTab');
    if (!container) return;

    this.populateMonthDropdown();
    const sched = this.getMonthSchedule(this.activeMonth);

    // Update Tickers
    const totalClaimElem = document.getElementById('daMetricTotalClaim');
    const workingDaysElem = document.getElementById('daMetricWorkingDays');
    const officePaidElem = document.getElementById('daMetricOfficePaid');
    const lastPaidDateElem = document.getElementById('daMetricLastPaidDate');
    const dueFromOfficeElem = document.getElementById('daMetricDueFromOffice');
    const rateBadgeElem = document.getElementById('daMetricCurrentRateBadge');

    if (totalClaimElem) totalClaimElem.innerText = formatBDT(sched.totalBillAmount);
    if (workingDaysElem) workingDaysElem.innerText = `${sched.workingDaysCount} Working Days`;
    if (officePaidElem) officePaidElem.innerText = formatBDT(sched.officePaidAmount);
    if (lastPaidDateElem) {
      lastPaidDateElem.innerText = sched.lastPaidDate ? `Last Paid: ${formatDate(sched.lastPaidDate)}` : 'No payment recorded yet';
    }
    if (dueFromOfficeElem) {
      dueFromOfficeElem.innerText = formatBDT(sched.dueFromOffice);
      dueFromOfficeElem.style.color = sched.dueFromOffice > 0 ? 'var(--danger)' : 'var(--success)';
    }
    if (rateBadgeElem) rateBadgeElem.innerText = `Active Rate: ৳${sched.standardRate}/Day`;

    // Render Table Body
    const tbody = document.getElementById('daDaysTableBody');
    if (tbody) {
      tbody.innerHTML = sched.daysList.map(d => {
        let statusBadge = '';
        let rowBg = '';

        if (d.isSpecialDuty) {
          statusBadge = '<span class="badge" style="background: #0284c7; color: white;"><i class="ri-flashlight-line"></i> Special Duty (Claimed)</span>';
          rowBg = 'background: rgba(2, 132, 199, 0.08);';
        } else if (d.isLeave) {
          statusBadge = '<span class="badge" style="background: #f59e0b; color: white;"><i class="ri-pause-circle-line"></i> Leave / Holiday (Excluded)</span>';
          rowBg = 'background: rgba(245, 158, 11, 0.06);';
        } else if (d.isFriday) {
          statusBadge = '<span class="badge" style="background: rgba(255,255,255,0.1); color: var(--text-muted);"><i class="ri-sun-line"></i> Friday (Weekly Off)</span>';
          rowBg = 'background: rgba(0,0,0,0.1); opacity: 0.85;';
        } else {
          statusBadge = '<span class="badge badge-success"><i class="ri-check-line"></i> Standard Working Day</span>';
        }

        const activityHint = d.hasActivity 
          ? `<span title="Activity logged in Daybook or Conveyance for this date" style="font-size: 0.72rem; color: var(--primary); font-weight: 600; margin-left: 0.4rem;"><i class="ri-footprint-line"></i> Active</span>` 
          : '';

        let actionBtn = '';
        if (d.isFriday && !d.isSpecialDuty) {
          actionBtn = `
            <button class="btn btn-primary btn-sm" onclick="DAManager.toggleDayDuty('${d.date}')" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" title="Mark this Friday as a Special Duty working day to claim DA allowance">
              <i class="ri-add-line"></i> + Duty (Claim ৳${sched.standardRate})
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
            <button class="btn btn-secondary btn-sm" onclick="DAManager.toggleDayDuty('${d.date}')" style="font-size: 0.75rem; padding: 0.2rem 0.5rem;" title="Mark this day as Leave or Off to exclude from DA">
              <i class="ri-close-line"></i> Mark Off
            </button>
          `;
        }

        return `
          <tr style="${rowBg}">
            <td>
              <strong style="color: var(--text-main); font-size: 0.95rem;">${formatDate(d.date)}</strong>
              ${activityHint}
            </td>
            <td>
              <span style="font-weight: 600; color: ${d.isFriday ? 'var(--warning)' : 'var(--text-muted)'};">
                ${d.dayName}
              </span>
            </td>
            <td>${statusBadge}</td>
            <td style="text-align: right; font-weight: 600; color: var(--text-muted);">
              ${d.isWorkingDay ? formatBDT(d.rate) : '৳0.00'}
            </td>
            <td style="text-align: right; font-weight: 800; color: ${d.amount > 0 ? 'var(--success)' : 'var(--text-muted)'}; font-size: 1rem;">
              ${formatBDT(d.amount)}
            </td>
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
    }

    // Render Office Payments List inside the Settlement card
    const paymentsListElem = document.getElementById('daOfficePaymentsContainer');
    if (paymentsListElem) {
      if (sched.payments.length === 0) {
        paymentsListElem.innerHTML = `
          <div style="font-size: 0.82rem; color: var(--text-muted); font-style: italic; padding: 0.5rem 0;">
            No office reimbursement payments recorded for ${sched.monthName} yet.
          </div>
        `;
      } else {
        paymentsListElem.innerHTML = sched.payments.map(p => `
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
    const sched = this.getMonthSchedule(this.activeMonth);
    const monthInput = document.getElementById('daPayModalMonth');
    const amountInput = document.getElementById('daPayModalAmount');
    const dateInput = document.getElementById('daPayModalDate');
    const remarkInput = document.getElementById('daPayModalRemark');

    if (monthInput) monthInput.value = this.activeMonth;
    if (amountInput) amountInput.value = sched.dueFromOffice > 0 ? sched.dueFromOffice.toFixed(2) : sched.totalBillAmount.toFixed(2);
    if (dateInput) dateInput.value = new Date().toISOString().split('T')[0];
    if (remarkInput) remarkInput.value = `DA Reimbursement for ${sched.monthName}`;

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
    alert(`✓ Office payment of ${formatBDT(amount)} recorded for ${month} successfully!`);
  },

  markFullMonthSettled() {
    const sched = this.getMonthSchedule(this.activeMonth);
    if (sched.dueFromOffice <= 0) {
      alert(`This month (${sched.monthName}) is already completely settled!`);
      return;
    }

    if (confirm(`Confirm recording full office settlement of ${formatBDT(sched.dueFromOffice)} for ${sched.monthName}?`)) {
      this.logDAPayment({
        month: this.activeMonth,
        paymentDate: new Date().toISOString().split('T')[0],
        amount: sched.dueFromOffice,
        method: 'Bank Transfer',
        remark: 'Full month settlement from office accounts'
      });
      alert(`✓ Full DA bill of ${formatBDT(sched.dueFromOffice)} marked as received from office!`);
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
    const sched = this.getMonthSchedule(this.activeMonth);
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
            <p style="font-size: 1rem; font-weight: 700; color: #0f172a; margin-top: 0.3rem;">Month: <span style="color: #0284c7;">${sched.monthName}</span></p>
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
            <div style="font-size: 0.72rem; color: #059669; font-weight: 600;">Full Month Bill</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: #64748b; font-weight: 700;">Office Settlement</div>
            <div style="font-size: 1.15rem; font-weight: 800; color: ${sched.dueFromOffice > 0 ? '#dc2626' : '#059669'};">
              ${sched.dueFromOffice > 0 ? `Due: ${formatBDT(sched.dueFromOffice)}` : 'SETTLED IN FULL'}
            </div>
            <div style="font-size: 0.72rem; color: #64748b;">
              ${sched.lastPaidDate ? `Paid: ${formatBDT(sched.officePaidAmount)} (${formatDate(sched.lastPaidDate)})` : 'Unpaid from office'}
            </div>
          </div>
        </div>

        <!-- Table of Claimed Days -->
        <table class="excel-table" style="width: 100%; margin-bottom: 1.5rem; font-size: 0.88rem;">
          <thead>
            <tr style="background: #0284c7; color: white;">
              <th style="width: 8%; text-align: center;">#</th>
              <th style="width: 25%;">Date & Day</th>
              <th style="width: 37%;">Duty Type & Nature of Work</th>
              <th style="width: 15%; text-align: right;">Daily Rate (৳)</th>
              <th style="width: 15%; text-align: right;">Claim Amount (৳)</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr style="background: #f1f5f9; font-weight: 700;">
              <td colspan="4" style="text-align: right;">Total DA Claim for ${sched.monthName} (${sched.workingDaysCount} Days):</td>
              <td style="text-align: right; color: #059669; font-size: 1rem;">${formatBDT(sched.totalBillAmount)}</td>
            </tr>
            <tr style="background: #e2e8f0; font-weight: 600;">
              <td colspan="5" style="text-align: right; color: #0284c7; font-size: 0.88rem;">
                <strong>Amount in Words:</strong> ${typeof numberToWordsBDT === 'function' ? numberToWordsBDT(sched.totalBillAmount) : ''}
              </td>
            </tr>
          </tfoot>
        </table>

        <!-- Signatures -->
        <div style="display: flex; justify-content: space-between; margin-top: 4.5rem; padding-top: 1rem; border-top: 1px dashed #cbd5e1;">
          <div style="text-align: center; min-width: 180px;">
            <div style="border-bottom: 1px solid #0f172a; margin-bottom: 0.4rem; height: 30px;"></div>
            <p style="font-size: 0.82rem; font-weight: 700; color: #0f172a;">Employee Signature<br>(Md Nazmul Hasan)</p>
          </div>
          <div style="text-align: center; min-width: 180px;">
            <div style="border-bottom: 1px solid #0f172a; margin-bottom: 0.4rem; height: 30px;"></div>
            <p style="font-size: 0.82rem; font-weight: 700; color: #0f172a;">Accounts Department<br>(Checked & Passed)</p>
          </div>
          <div style="text-align: center; min-width: 180px;">
            <div style="border-bottom: 1px solid #0f172a; margin-bottom: 0.4rem; height: 30px;"></div>
            <p style="font-size: 0.82rem; font-weight: 700; color: #0f172a;">Approved By<br>(Managing Director / GM)</p>
          </div>
        </div>

      </div>
    `;

    modalBody.innerHTML = voucherHtml;
    openModal('daVoucherModal');
  },

  downloadDAPDF() {
    const filename = `Jago_DA_Bill_${this.activeMonth}.pdf`;
    if (typeof downloadElementAsPDF === 'function') {
      downloadElementAsPDF('daVoucherModalBody', filename);
    } else {
      window.print();
    }
  }
};
