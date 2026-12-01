/* Master Data Input Hub Component for Jago Corporation PLC */

const MasterInputManager = {
  init() {
    this.bindEvents();
    this.updateInvoiceDatalist('masterCollPartyName', 'masterCollInvoiceDatalist');
    this.updateInvoiceDatalist('masterCashPartyName', 'masterCashInvoiceDatalist');
  },

  bindEvents() {
    // Invoice Lookup events for Collection (Both 'input' and 'change' for instant preview)
    const collInvInput = document.getElementById('masterCollInvoiceNo');
    if (collInvInput) {
      collInvInput.addEventListener('input', () => this.autoFillFromInvoice('masterCollPartyName', 'masterCollInvoiceNo', 'masterCollAmount', 'masterCollItemDetailsPreview'));
      collInvInput.addEventListener('change', () => this.autoFillFromInvoice('masterCollPartyName', 'masterCollInvoiceNo', 'masterCollAmount', 'masterCollItemDetailsPreview'));
    }

    // Invoice Lookup events for Cash in Hand
    const cashInvInput = document.getElementById('masterCashInvoiceNo');
    if (cashInvInput) {
      cashInvInput.addEventListener('input', () => this.autoFillFromInvoice('masterCashPartyName', 'masterCashInvoiceNo', 'masterCashAmount', 'masterCashItemDetailsPreview'));
      cashInvInput.addEventListener('change', () => this.autoFillFromInvoice('masterCashPartyName', 'masterCashInvoiceNo', 'masterCashAmount', 'masterCashItemDetailsPreview'));
    }

    // Master Collection Form Submit
    const collForm = document.getElementById('masterCollectionForm');
    if (collForm) {
      collForm.addEventListener('submit', (e) => this.onCollectionSubmit(e));
    }

    // Master Delivery Form Submit & Duplicate Invoice Check
    const delivInvInput = document.getElementById('masterDelivInvoiceNo');
    const delivVatInput = document.getElementById('masterDelivVatInvoiceNo');
    if (delivInvInput) {
      delivInvInput.addEventListener('input', () => this.checkDuplicateDeliveryWarning());
      delivInvInput.addEventListener('change', () => this.checkDuplicateDeliveryWarning());
    }
    if (delivVatInput) {
      delivVatInput.addEventListener('input', () => this.checkDuplicateDeliveryWarning());
      delivVatInput.addEventListener('change', () => this.checkDuplicateDeliveryWarning());
    }

    const delivForm = document.getElementById('masterDeliveryForm');
    if (delivForm) {
      delivForm.addEventListener('submit', (e) => this.onDeliverySubmit(e));
    }

    // Master Cash In Hand Form Submit
    const cashForm = document.getElementById('masterCashForm');
    if (cashForm) {
      cashForm.addEventListener('submit', (e) => this.onCashSubmit(e));
    }

    // Master Order In Hand Form Submit
    const orderForm = document.getElementById('masterOrderForm');
    if (orderForm) {
      orderForm.addEventListener('submit', (e) => this.onOrderSubmit(e));
    }
  },

  // Called when customer dropdown selection changes
  onPartySelectChange(mode) {
    if (mode === 'coll') {
      this.updateInvoiceDatalist('masterCollPartyName', 'masterCollInvoiceDatalist');
      this.autoFillFromInvoice('masterCollPartyName', 'masterCollInvoiceNo', 'masterCollAmount', 'masterCollItemDetailsPreview');
    } else if (mode === 'cash') {
      this.updateInvoiceDatalist('masterCashPartyName', 'masterCashInvoiceDatalist');
      this.autoFillFromInvoice('masterCashPartyName', 'masterCashInvoiceNo', 'masterCashAmount', 'masterCashItemDetailsPreview');
    }
  },

  // Populate datalist with unpaid / active invoices for selected customer
  updateInvoiceDatalist(partySelectId, datalistId) {
    const datalist = document.getElementById(datalistId);
    if (!datalist || typeof InvoiceManager === 'undefined') return;

    const partySelect = document.getElementById(partySelectId);
    const partyName = partySelect ? (partySelect.value || '').trim().toLowerCase() : '';

    const allInvoices = InvoiceManager.getAllInvoices();
    let relevantInvoices = allInvoices;

    if (partyName) {
      relevantInvoices = allInvoices.filter(inv => inv.partyLower === partyName);
    }

    // Sort: open / due invoices first, then newest
    relevantInvoices.sort((a, b) => {
      if (a.dueAmount > 0 && b.dueAmount <= 0) return -1;
      if (a.dueAmount <= 0 && b.dueAmount > 0) return 1;
      return (b.date + b.time).localeCompare(a.date + a.time);
    });

    datalist.innerHTML = relevantInvoices.map(inv => {
      const statusLabel = inv.dueAmount <= 0 ? 'PAID' : (inv.paidAmount > 0 ? `DUE ${formatBDT(inv.dueAmount)} (PARTIAL)` : `DUE ${formatBDT(inv.dueAmount)}`);
      return `<option value="${inv.invoiceNo}">Invoice #${inv.invoiceNo} &bull; ${inv.partyName} &bull; ${statusLabel} &bull; Total ${formatBDT(inv.totalAmount)}</option>`;
    }).join('');
  },

  // Auto Lookup Invoice and calculate total bill, paid amount, remaining due, and auto-populate remaining taka
  autoFillFromInvoice(partySelectId, invInputId, amountInputId, previewElemId) {
    const partySelect = document.getElementById(partySelectId);
    const partyName = partySelect ? (partySelect.value || '').trim() : '';
    const invInput = document.getElementById(invInputId);
    const rawInvoiceNo = invInput ? invInput.value.trim() : '';
    const amountInput = document.getElementById(amountInputId);
    const previewElem = document.getElementById(previewElemId);

    if (!rawInvoiceNo) {
      if (previewElem) previewElem.style.display = 'none';
      return;
    }

    const cleanIdStr = (str) => {
      if (!str) return '';
      return String(str)
        .toUpperCase()
        .replace(/^(INVOICE|INV|VAT)[-_#\s]*/i, '')
        .replace(/[^A-Z0-9]/g, '')
        .trim();
    };

    const cleanInput = cleanIdStr(rawInvoiceNo);
    let matchedInv = null;

    if (typeof InvoiceManager !== 'undefined') {
      const allInvoices = InvoiceManager.getAllInvoices();
      const partyLower = partyName.toLowerCase();

      // Priority 1: Match by customer + invoiceNo or vatInvoiceNo
      if (partyLower) {
        matchedInv = allInvoices.find(inv => 
          inv.partyLower === partyLower &&
          (inv.cleanInvNo === cleanInput || (inv.cleanVatNo && inv.cleanVatNo === cleanInput))
        );
      }

      // Priority 2: Match across all invoices by cleanInvNo
      if (!matchedInv) {
        matchedInv = allInvoices.find(inv => 
          inv.cleanInvNo === cleanInput || (inv.cleanVatNo && inv.cleanVatNo === cleanInput)
        );
      }
    }

    if (matchedInv) {
      // Auto select customer in dropdown if not set or different
      if (partySelect && (!partySelect.value || partySelect.value.toLowerCase() !== matchedInv.partyName.toLowerCase())) {
        for (let i = 0; i < partySelect.options.length; i++) {
          if (partySelect.options[i].value.toLowerCase() === matchedInv.partyName.toLowerCase()) {
            partySelect.selectedIndex = i;
            break;
          }
        }
      }

      const totalBill = matchedInv.totalAmount;
      const paidSoFar = matchedInv.paidAmount;
      const remainingDue = matchedInv.dueAmount;

      if (remainingDue > 0) {
        // Invoice has remaining due: auto fill Collection Amount with exact remaining due taka
        if (amountInput) {
          amountInput.value = remainingDue.toFixed(2);
        }

        if (previewElem) {
          previewElem.style.display = 'block';
          previewElem.style.background = 'rgba(2, 132, 199, 0.08)';
          previewElem.style.border = '1.5px solid var(--primary)';
          previewElem.style.color = 'var(--text-main)';
          previewElem.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.3rem;">
              <strong style="color: var(--primary); font-size: 0.95rem;">
                <i class="ri-bill-line"></i> Invoice #${matchedInv.invoiceNo} &bull; ${matchedInv.partyName}
              </strong>
              <span class="badge ${matchedInv.status === 'partial' ? 'badge-primary' : 'badge-danger'}" style="font-size: 0.75rem;">
                ${matchedInv.status === 'partial' ? 'Partial Paid' : 'Unpaid Due'}
              </span>
            </div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5rem; text-align: center; background: rgba(0,0,0,0.14); padding: 0.6rem; border-radius: 6px; margin-bottom: 0.4rem;">
              <div>
                <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase;">Total Invoice Bill</div>
                <div style="font-weight: 700; color: var(--text-main); font-size: 0.95rem;">${formatBDT(totalBill)}</div>
              </div>
              <div>
                <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase;">Already Paid</div>
                <div style="font-weight: 700; color: var(--success); font-size: 0.95rem;">${formatBDT(paidSoFar)}</div>
              </div>
              <div>
                <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase;">Remaining Due</div>
                <div style="font-weight: 800; color: var(--danger); font-size: 1.05rem;">${formatBDT(remainingDue)}</div>
              </div>
            </div>
            <div style="font-size: 0.8rem; color: var(--primary); display: flex; align-items: center; gap: 0.3rem;">
              <i class="ri-information-line"></i>
              <span>Collection Amount auto-filled with remaining due: <strong>${formatBDT(remainingDue)}</strong>. You can adjust if receiving partial payment.</span>
            </div>
          `;
        }
      } else {
        // Invoice is FULLY PAID (dueAmount <= 0)
        if (amountInput) {
          amountInput.value = '';
        }

        if (previewElem) {
          previewElem.style.display = 'block';
          previewElem.style.background = 'rgba(239, 68, 68, 0.12)';
          previewElem.style.border = '1.5px solid var(--danger)';
          previewElem.style.color = 'var(--danger)';
          previewElem.innerHTML = `
            <div style="display: flex; align-items: center; gap: 0.4rem; font-weight: 700; font-size: 0.95rem; margin-bottom: 0.3rem;">
              <i class="ri-error-warning-fill" style="font-size: 1.25rem;"></i>
              <span>Invoice #${matchedInv.invoiceNo} is ALREADY FULLY PAID!</span>
            </div>
            <div style="font-size: 0.85rem; color: var(--text-main); margin-bottom: 0.4rem;">
              Total Bill: <strong>${formatBDT(totalBill)}</strong> &bull; Already Paid: <strong style="color: var(--success);">${formatBDT(paidSoFar)}</strong> &bull; Remaining Due: <strong style="color: var(--success);">৳0.00</strong>
            </div>
            <div style="font-size: 0.82rem; font-weight: 600; background: rgba(239, 68, 68, 0.18); padding: 0.4rem 0.6rem; border-radius: 4px;">
              ⚠️ Cannot save collection! This invoice has already been fully paid and settled.
            </div>
          `;
        }
      }
    } else if (previewElem) {
      previewElem.style.display = 'block';
      previewElem.style.background = 'rgba(255, 255, 255, 0.05)';
      previewElem.style.border = '1px solid var(--border-color)';
      previewElem.style.color = 'var(--text-muted)';
      previewElem.innerHTML = `<i class="ri-information-line"></i> Invoice #${rawInvoiceNo} not found in existing deliveries. You can enter details and amount manually.`;
    }
  },

  // Submit 1: Collection
  onCollectionSubmit(e) {
    e.preventDefault();
    const dateVal = document.getElementById('masterHubDate').value || document.getElementById('selectedDateInput').value;
    const partyName = document.getElementById('masterCollPartyName').value;
    const invoiceNo = document.getElementById('masterCollInvoiceNo').value ? document.getElementById('masterCollInvoiceNo').value.trim() : '';
    const amount = parseFloat(document.getElementById('masterCollAmount').value) || 0;
    const paymentMethod = document.getElementById('masterCollMethod').value;
    const bankDetails = document.getElementById('masterCollBankNotes').value;
    const time = document.getElementById('masterCollTime').value || '12:00 PM';

    if (!partyName || amount <= 0) {
      alert('Please select Party / Customer Name and enter valid Collection Amount.');
      return;
    }

    // Invoice Settlement Validation: Strictly block saving if already fully paid or if amount exceeds due
    if (invoiceNo && typeof InvoiceManager !== 'undefined') {
      const cleanId = (s) => (s || '').toUpperCase().replace(/^(INVOICE|INV|VAT)[-_#\s]*/i, '').replace(/[^A-Z0-9]/g, '').trim();
      const cleanInput = cleanId(invoiceNo);
      const allInvoices = InvoiceManager.getAllInvoices();
      const partyLower = partyName.trim().toLowerCase();

      const matched = allInvoices.find(inv => 
        (inv.cleanInvNo === cleanInput || inv.cleanVatNo === cleanInput) &&
        (!partyLower || inv.partyLower === partyLower)
      ) || allInvoices.find(inv => inv.cleanInvNo === cleanInput || inv.cleanVatNo === cleanInput);

      if (matched) {
        if (matched.dueAmount <= 0) {
          alert(`Cannot save entry!\n\nInvoice #${matched.invoiceNo} is already FULLY PAID.\n\nTotal Bill: ${formatBDT(matched.totalAmount)}\nAlready Paid: ${formatBDT(matched.paidAmount)}\nRemaining Due: ৳0.00\n\nThe system cannot accept collections for fully settled invoices.`);
          return;
        }
        if (amount > matched.dueAmount) {
          alert(`Cannot save entry!\n\nCollection amount (${formatBDT(amount)}) exceeds the remaining due balance of ${formatBDT(matched.dueAmount)} for Invoice #${matched.invoiceNo}.\n\nMaximum allowed collection for this invoice is ${formatBDT(matched.dueAmount)}.`);
          return;
        }
      }
    }

    const remark = bankDetails ? `Bank/Deposit: ${bankDetails}` : '';

    DayBookManager.addEntry({
      date: dateVal,
      type: 'collection',
      time,
      partyName,
      invoiceNo,
      amount,
      paymentMethod,
      remark
    });

    this.showHubAlert('masterHubAlert', `✓ Collection of ${formatBDT(amount)} from "${partyName}" logged successfully into Daybook & Party Ledger!`);
    document.getElementById('masterCollectionForm').reset();
    document.getElementById('masterCollTime').value = '12:00 PM';
    if (document.getElementById('masterCollItemDetailsPreview')) {
      document.getElementById('masterCollItemDetailsPreview').style.display = 'none';
    }

    this.updateInvoiceDatalist('masterCollPartyName', 'masterCollInvoiceDatalist');
    refreshCurrentTabContent();
    updateDashboardMetrics();
  },

  findDuplicateDeliveryInvoices(invoiceNo, vatInvoiceNo) {
    const cleanId = (s) => (s || '').toUpperCase().replace(/^(INVOICE|INV|VAT)[-_#\s]*/i, '').replace(/[^A-Z0-9]/g, '').trim();
    const cleanInv = cleanId(invoiceNo);
    const cleanVat = cleanId(vatInvoiceNo);
    if (!cleanInv && !cleanVat) return [];

    const entries = typeof DayBookManager !== 'undefined' ? DayBookManager.getDaybookEntries() : [];
    return entries.filter(entry => {
      if (entry.type !== 'delivery') return false;
      const eInv = cleanId(entry.invoiceNo);
      const eVat = cleanId(entry.vatInvoiceNo);
      const matchInv = cleanInv && (eInv === cleanInv || eVat === cleanInv);
      const matchVat = cleanVat && (eVat === cleanVat || eInv === cleanVat);
      return matchInv || matchVat;
    });
  },

  checkDuplicateDeliveryWarning() {
    const warningBox = document.getElementById('masterDelivDupWarning');
    if (!warningBox) return;

    const invoiceNo = document.getElementById('masterDelivInvoiceNo')?.value || '';
    const vatInvoiceNo = document.getElementById('masterDelivVatInvoiceNo')?.value || '';
    const matches = this.findDuplicateDeliveryInvoices(invoiceNo, vatInvoiceNo);

    if (matches.length === 0) {
      warningBox.style.display = 'none';
      warningBox.innerHTML = '';
      return;
    }

    const latest = matches[0];
    const dispInv = invoiceNo.trim() || vatInvoiceNo.trim();
    warningBox.style.display = 'block';
    warningBox.innerHTML = `<i class="ri-error-warning-fill"></i> <strong>Duplicate Notice:</strong> Invoice <strong>#${dispInv}</strong> is already entered in Delivery (${matches.length}x — Latest: <strong>${formatDate(latest.date)}</strong>, <strong>${latest.partyName}</strong>, <strong>${formatBDT(latest.amount)}</strong>). Saving will ask for confirmation.`;
  },

  // Submit 2: Delivery
  onDeliverySubmit(e) {
    e.preventDefault();
    const dateVal = document.getElementById('masterHubDate').value || document.getElementById('selectedDateInput').value;
    const partyName = document.getElementById('masterDelivPartyName').value;
    const invoiceNo = document.getElementById('masterDelivInvoiceNo').value;
    const vatInvoiceNo = document.getElementById('masterDelivVatInvoiceNo').value;
    const time = document.getElementById('masterDelivTime').value || '12:00 PM';
    const remark = document.getElementById('masterDelivRemark').value;

    const rows = document.querySelectorAll('.master-deliv-prod-row');
    const itemsList = [];
    rows.forEach(row => {
      const select = row.querySelector('.db-prod-select');
      const qty = parseFloat(row.querySelector('.db-prod-qty')?.value) || 1;
      const unitPrice = parseFloat(row.querySelector('.db-prod-price')?.value) || 0;

      if (select && select.value) {
        const opt = select.options[select.selectedIndex];
        const itemName = opt ? opt.getAttribute('data-name') || '' : '';
        itemsList.push({
          itemId: select.value,
          itemName,
          qty,
          unitPrice,
          subtotal: qty * unitPrice
        });
      }
    });

    const customAmount = parseFloat(document.getElementById('masterDelivAmount').value) || 0;

    if (!partyName) {
      alert('Please select Customer / Shop Name for Delivery.');
      return;
    }

    const dupMatches = this.findDuplicateDeliveryInvoices(invoiceNo, vatInvoiceNo);
    if (dupMatches.length > 0) {
      const dispInv = invoiceNo.trim() || vatInvoiceNo.trim();
      const details = dupMatches.slice(0, 3).map(m => `• ${formatDate(m.date)} | ${m.partyName} | ${formatBDT(m.amount)}`).join('\n');
      const allowReEntry = confirm(
        `⚠️ Duplicate Invoice Number Detected!\n\n` +
        `Invoice #${dispInv} is already entered in Delivery (${dupMatches.length} existing record${dupMatches.length > 1 ? 's' : ''}):\n` +
        `${details}\n\n` +
        `Do you want to re-enter this same invoice number again?\n` +
        `• Click OK (Yes) to save this entry anyway.\n` +
        `• Click Cancel (No) to stop and change the invoice number.`
      );
      if (!allowReEntry) {
        return;
      }
    }

    DayBookManager.addEntry({
      date: dateVal,
      type: 'delivery',
      time,
      partyName,
      invoiceNo,
      vatInvoiceNo,
      items: itemsList,
      amount: customAmount,
      remark
    });

    this.showHubAlert('masterHubAlert', `✓ Product Delivery for "${partyName}" logged into Daybook & Party Ledger!`);
    document.getElementById('masterDeliveryForm').reset();
    document.getElementById('masterDelivTime').value = '12:00 PM';
    const dupWarnBox = document.getElementById('masterDelivDupWarning');
    if (dupWarnBox) {
      dupWarnBox.style.display = 'none';
      dupWarnBox.innerHTML = '';
    }
    const container = document.getElementById('masterDelivProdRowsContainer');
    if (container) {
      container.innerHTML = '';
      this.addMasterDeliveryRow();
    }

    refreshCurrentTabContent();
    updateDashboardMetrics();
  },

  // Submit 3: Cash in Hand
  onCashSubmit(e) {
    e.preventDefault();
    const dateVal = document.getElementById('masterHubDate').value || document.getElementById('selectedDateInput').value;
    const partyName = document.getElementById('masterCashPartyName').value;
    const invoiceNo = document.getElementById('masterCashInvoiceNo').value ? document.getElementById('masterCashInvoiceNo').value.trim() : '';
    const recipientPerson = document.getElementById('masterCashRecipient').value;
    const recipientOther = document.getElementById('masterCashRecipientOther') ? document.getElementById('masterCashRecipientOther').value : '';
    const amount = parseFloat(document.getElementById('masterCashAmount').value) || 0;
    const time = document.getElementById('masterCashTime').value || '12:00 PM';
    const remark = document.getElementById('masterCashRemark').value;

    if (!partyName || amount <= 0) {
      alert('Please select Party / Shop Name and enter Amount for Cash in Hand.');
      return;
    }

    // Invoice Settlement Validation for Cash In Hand
    if (invoiceNo && typeof InvoiceManager !== 'undefined') {
      const cleanId = (s) => (s || '').toUpperCase().replace(/^(INVOICE|INV|VAT)[-_#\s]*/i, '').replace(/[^A-Z0-9]/g, '').trim();
      const cleanInput = cleanId(invoiceNo);
      const allInvoices = InvoiceManager.getAllInvoices();
      const partyLower = partyName.trim().toLowerCase();

      const matched = allInvoices.find(inv => 
        (inv.cleanInvNo === cleanInput || inv.cleanVatNo === cleanInput) &&
        (!partyLower || inv.partyLower === partyLower)
      ) || allInvoices.find(inv => inv.cleanInvNo === cleanInput || inv.cleanVatNo === cleanInput);

      if (matched) {
        if (matched.dueAmount <= 0) {
          alert(`Cannot save entry!\n\nInvoice #${matched.invoiceNo} is already FULLY PAID.\n\nTotal Bill: ${formatBDT(matched.totalAmount)}\nAlready Paid: ${formatBDT(matched.paidAmount)}\nRemaining Due: ৳0.00\n\nThe system cannot accept collections for fully settled invoices.`);
          return;
        }
        if (amount > matched.dueAmount) {
          alert(`Cannot save entry!\n\nCollection amount (${formatBDT(amount)}) exceeds the remaining due balance of ${formatBDT(matched.dueAmount)} for Invoice #${matched.invoiceNo}.\n\nMaximum allowed collection for this invoice is ${formatBDT(matched.dueAmount)}.`);
          return;
        }
      }
    }

    const finalRecipient = recipientPerson === 'Other Office Person' ? `Office Person: ${recipientOther}` : recipientPerson;

    DayBookManager.addEntry({
      date: dateVal,
      type: 'cashInHand',
      time,
      partyName,
      invoiceNo,
      recipientPerson: finalRecipient,
      amount,
      remark
    });

    this.showHubAlert('masterHubAlert', `✓ Cash in Hand of ${formatBDT(amount)} (${finalRecipient}) logged into Daybook!`);
    document.getElementById('masterCashForm').reset();
    document.getElementById('masterCashTime').value = '12:00 PM';
    if (document.getElementById('masterCashItemDetailsPreview')) {
      document.getElementById('masterCashItemDetailsPreview').style.display = 'none';
    }

    this.updateInvoiceDatalist('masterCashPartyName', 'masterCashInvoiceDatalist');
    refreshCurrentTabContent();
    updateDashboardMetrics();
  },

  // Submit 4: Order in Hand
  onOrderSubmit(e) {
    e.preventDefault();
    const dateVal = document.getElementById('masterHubDate').value || document.getElementById('selectedDateInput').value;
    const partyName = document.getElementById('masterOrderPartyName').value;
    const time = document.getElementById('masterOrderTime').value || '12:00 PM';
    const remark = document.getElementById('masterOrderRemark').value;

    const rows = document.querySelectorAll('.master-order-prod-row');
    const itemsList = [];
    rows.forEach(row => {
      const select = row.querySelector('.db-prod-select');
      const qty = parseFloat(row.querySelector('.db-prod-qty')?.value) || 1;
      const unitPrice = parseFloat(row.querySelector('.db-prod-price')?.value) || 0;

      if (select && select.value) {
        const opt = select.options[select.selectedIndex];
        const itemName = opt ? opt.getAttribute('data-name') || '' : '';
        itemsList.push({
          itemId: select.value,
          itemName,
          qty,
          unitPrice,
          subtotal: qty * unitPrice
        });
      }
    });

    const customAmount = parseFloat(document.getElementById('masterOrderAmount').value) || 0;

    if (!partyName) {
      alert('Please select Customer / Shop Name for Order in Hand.');
      return;
    }

    DayBookManager.addEntry({
      date: dateVal,
      type: 'orderInHand',
      time,
      partyName,
      items: itemsList,
      amount: customAmount,
      remark
    });

    this.showHubAlert('masterHubAlert', `✓ Order in Hand for "${partyName}" recorded!`);
    document.getElementById('masterOrderForm').reset();
    document.getElementById('masterOrderTime').value = '12:00 PM';
    const container = document.getElementById('masterOrderProdRowsContainer');
    if (container) {
      container.innerHTML = '';
      this.addMasterOrderRow();
    }

    refreshCurrentTabContent();
    updateDashboardMetrics();
  },

  showHubAlert(elemId, message) {
    const alertBox = document.getElementById(elemId);
    if (alertBox) {
      alertBox.style.display = 'block';
      alertBox.innerHTML = message;
      setTimeout(() => {
        alertBox.style.display = 'none';
      }, 5000);
    }
  },

  addMasterDeliveryRow() {
    this.createProductRow('masterDelivProdRowsContainer', 'master-deliv-prod-row', 'recalcMasterDelivTotal');
  },

  addMasterOrderRow() {
    this.createProductRow('masterOrderProdRowsContainer', 'master-order-prod-row', 'recalcMasterOrderTotal');
  },

  createProductRow(containerId, rowClass, recalcFnName) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const items = ItemManager.getItems();
    const rowId = 'master-row-' + Math.random().toString(36).substr(2, 9);

    let optionsHtml = '<option value="">Select Water Purifier Product</option>';
    optionsHtml += items.map(i => `<option value="${i.id}" data-price="${i.price}" data-name="${i.name}">${i.name} (${formatBDT(i.price)})</option>`).join('');

    const rowDiv = document.createElement('div');
    rowDiv.className = `${rowClass} form-row`;
    rowDiv.id = rowId;
    rowDiv.style.alignItems = 'center';
    rowDiv.style.gap = '0.5rem';

    rowDiv.innerHTML = `
      <div style="flex: 2.5;">
        <select class="form-select db-prod-select" required onchange="MasterInputManager.onProductRowChange('${rowId}', '${recalcFnName}')">
          ${optionsHtml}
        </select>
      </div>
      <div style="flex: 1;">
        <input type="number" min="1" value="1" class="form-control db-prod-qty" placeholder="Qty" required oninput="${recalcFnName}()">
      </div>
      <div style="flex: 1.2;">
        <input type="number" step="0.01" class="form-control db-prod-price" placeholder="Unit ৳" required oninput="${recalcFnName}()">
      </div>
      <div style="width: 38px;">
        <button type="button" class="btn btn-danger btn-sm" onclick="document.getElementById('${rowId}').remove(); ${recalcFnName}();" title="Remove Item" style="padding: 0.45rem;">
          <i class="ri-delete-bin-line"></i>
        </button>
      </div>
    `;

    container.appendChild(rowDiv);
  },

  onProductRowChange(rowId, recalcFnName) {
    const row = document.getElementById(rowId);
    if (!row) return;

    const select = row.querySelector('.db-prod-select');
    const priceInput = row.querySelector('.db-prod-price');

    if (select && priceInput) {
      const opt = select.options[select.selectedIndex];
      if (opt && opt.value) {
        const p = parseFloat(opt.getAttribute('data-price')) || 0;
        priceInput.value = p;
      }
    }
    if (window[recalcFnName]) window[recalcFnName]();
  }
};

// Global Recalc Helpers
function recalcMasterDelivTotal() {
  const rows = document.querySelectorAll('.master-deliv-prod-row');
  let total = 0;
  rows.forEach(r => {
    const q = parseFloat(r.querySelector('.db-prod-qty')?.value) || 0;
    const p = parseFloat(r.querySelector('.db-prod-price')?.value) || 0;
    total += (q * p);
  });
  const input = document.getElementById('masterDelivAmount');
  if (input) input.value = total;
}

function recalcMasterOrderTotal() {
  const rows = document.querySelectorAll('.master-order-prod-row');
  let total = 0;
  rows.forEach(r => {
    const q = parseFloat(r.querySelector('.db-prod-qty')?.value) || 0;
    const p = parseFloat(r.querySelector('.db-prod-price')?.value) || 0;
    total += (q * p);
  });
  const input = document.getElementById('masterOrderAmount');
  if (input) input.value = total;
}
