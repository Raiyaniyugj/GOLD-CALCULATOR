(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GoldPricing = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CARAT_TO_GRAM = 0.2;

  const PURITY_PRESETS = [
    { id: '24K', label: '24K', hallmark: '100%', factor: 1.0, purityPct: 100.0 },
    { id: '22K', label: '22K', hallmark: '93%', factor: 0.93, purityPct: 93.0 },
    { id: '18K', label: '18K', hallmark: '76.5%', factor: 0.765, purityPct: 76.5 },
    { id: '14K', label: '14K', hallmark: '60%', factor: 0.6, purityPct: 60.0 },
    { id: '9K', label: '9K', hallmark: '42%', factor: 0.42, purityPct: 42.0 },
  ];

  const DEFAULT_DIAMOND_GRADES = [
    { id: 'nat-vvs-ef', name: 'Natural VVS-EF', ratePerCt: 65000 },
    { id: 'nat-vvs-gh', name: 'Natural VVS-GH', ratePerCt: 52000 },
    { id: 'nat-vs-gh', name: 'Natural VS-GH', ratePerCt: 42000 },
    { id: 'nat-si-ij', name: 'Natural SI-IJ', ratePerCt: 30000 },
    { id: 'cvd-vvs', name: 'Lab-Grown (CVD) VVS', ratePerCt: 18000 },
    { id: 'polki', name: 'Polki / Uncut', ratePerCt: 28000 },
  ];

  const DEFAULT_STONE_PRESETS = [
    { id: 'emerald', name: 'Emerald (Panna)', unit: 'ct', rate: 3500 },
    { id: 'ruby', name: 'Ruby (Manik)', unit: 'ct', rate: 4000 },
    { id: 'sapphire', name: 'Sapphire (Neelam)', unit: 'ct', rate: 4500 },
    { id: 'pearl', name: 'Pearl (Moti)', unit: 'g', rate: 800 },
    { id: 'kundan', name: 'Kundan / Meena', unit: 'g', rate: 450 },
    { id: 'cz', name: 'CZ / AD Stone', unit: 'g', rate: 150 },
  ];

  const CURRENCIES = [
    { code: 'INR', symbol: '₹', locale: 'en-IN', name: 'Indian Rupee (₹)' },
    { code: 'USD', symbol: '$', locale: 'en-US', name: 'US Dollar ($)' },
    { code: 'AED', symbol: 'AED ', locale: 'en-AE', name: 'UAE Dirham (AED)' },
    { code: 'GBP', symbol: '£', locale: 'en-GB', name: 'British Pound (£)' },
    { code: 'EUR', symbol: '€', locale: 'en-IE', name: 'Euro (€)' },
    { code: 'SGD', symbol: 'S$', locale: 'en-SG', name: 'Singapore Dollar (S$)' },
    { code: 'CAD', symbol: 'C$', locale: 'en-CA', name: 'Canadian Dollar (C$)' },
    { code: 'AUD', symbol: 'A$', locale: 'en-AU', name: 'Australian Dollar (A$)' },
    { code: 'SAR', symbol: 'SAR ', locale: 'en-SA', name: 'Saudi Riyal (SAR)' },
    { code: 'QAR', symbol: 'QAR ', locale: 'en-QA', name: 'Qatari Riyal (QAR)' },
    { code: 'OMR', symbol: 'OMR ', locale: 'en-OM', name: 'Omani Rial (OMR)' },
    { code: 'KWD', symbol: 'KWD ', locale: 'en-KW', name: 'Kuwaiti Dinar (KWD)' },
  ];

  function createDefaultSettings() {
    return {
      currency: 'INR',
      rateUnit: '10g', // '10g' | '1g'
      gold24kPerGram: 10000, // editable sample rate: ₹1,00,000 / 10g
      manualPurityRates: {
        '24K': null,
        '22K': null,
        '18K': null,
        '14K': null,
        '9K': null,
      },
      diamondGrades: DEFAULT_DIAMOND_GRADES.map((g) => ({ ...g })),
      stonePresets: DEFAULT_STONE_PRESETS.map((s) => ({ ...s })),
      defaultWastage: { mode: 'none', value: 0 },
      defaultLabour: { mode: 'per_gram', value: 650 }, // 'none' | 'per_gram' | 'percent' | 'flat'
      defaultHallmarkEnabled: false,
      defaultHallmarkPerPiece: 0,
      defaultCertFee: 0,
      tax: {
        mode: 'composite', // 'composite' | 'split' | 'none'
        compositeRate: 3, // India retail finished jewellery GST
        metalRate: 3, // Metal/diamond/stones GST in split mode
        labourRate: 5, // Pure job-work making charge GST (SAC 9988) in split mode
        displayStyle: 'simple', // 'simple' | 'cgst_sgst' | 'igst'
        inclusive: false, // Reverse-calculate tax from tax-inclusive amount
        activePresetId: null,
      },
      customTaxPresets: [],
      roundOff: true,
      shop: {
        name: 'Valam Fine Jewellery',
        tagline: 'Fine Gold & Diamond Jewellery',
        address: '',
        phone: '',
        gstin: '',
        estimatePrefix: 'EST',
        terms: 'Prices are valid for the day of issue only. Subject to final weight & purity verification on billing.',
      },
      lastUpdated: new Date().toISOString(),
    };
  }

  function toNum(v, fallback = 0) {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function clampNonNeg(v) {
    const n = toNum(v, 0);
    return n < 0 ? 0 : n;
  }

  function round2(n) {
    return Math.round((toNum(n, 0) + Number.EPSILON) * 100) / 100;
  }

  function round3(n) {
    return Math.round((toNum(n, 0) + Number.EPSILON) * 1000) / 1000;
  }

  function getCurrencyMeta(code) {
    return CURRENCIES.find((c) => c.code === code) || CURRENCIES[0];
  }

  function formatMoney(amount, currencyCode, decimals = 2) {
    const meta = getCurrencyMeta(currencyCode);
    const val = toNum(amount, 0);
    const abs = Math.abs(val);
    const formatted = abs.toLocaleString(meta.locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    return (val < 0 ? '-' : '') + meta.symbol + formatted;
  }

  function formatWeight(grams, decimals = 3) {
    return toNum(grams, 0).toFixed(decimals);
  }

  function getPurityInfo(purityId, customPurityPct) {
    if (purityId === 'CUSTOM') {
      const pct = Math.min(100, clampNonNeg(customPurityPct));
      return {
        id: 'CUSTOM',
        label: `${pct.toFixed(1).replace(/\.0$/, '')}%`,
        hallmark: Math.round(pct * 10).toString(),
        factor: pct / 100,
        purityPct: pct,
      };
    }
    return PURITY_PRESETS.find((p) => p.id === purityId) || PURITY_PRESETS[1];
  }

  function getGoldRatePerGram(settings, purityId, customPurityPct) {
    const base24 = clampNonNeg(settings.gold24kPerGram);
    if (purityId === 'CUSTOM') {
      const pct = Math.min(100, clampNonNeg(customPurityPct));
      return round2(base24 * (pct / 100));
    }
    const manual = settings.manualPurityRates && settings.manualPurityRates[purityId];
    if (manual !== null && manual !== undefined && manual !== '' && Number.isFinite(Number(manual)) && Number(manual) >= 0) {
      return round2(Number(manual));
    }
    const info = getPurityInfo(purityId, customPurityPct);
    return round2(base24 * info.factor);
  }

  function calculateDiamondLine(line) {
    const weightCt = clampNonNeg(line.weightCt);
    const ratePerCt = clampNonNeg(line.ratePerCt);
    const certFee = 0;
    const pcs = Math.max(0, Math.round(toNum(line.pcs, 0)));
    const deductWeight = line.deductWeight !== false;
    const weightGrams = round3(weightCt * CARAT_TO_GRAM);
    const stoneAmount = round2(weightCt * ratePerCt);
    const amount = round2(stoneAmount);
    return {
      weightCt,
      ratePerCt,
      certFee,
      pcs,
      deductWeight,
      weightGrams,
      stoneAmount,
      amount,
    };
  }

  function calculateStoneLine(line) {
    const unit = line.unit || 'ct'; // 'ct' | 'g' | 'flat'
    const weight = clampNonNeg(line.weight);
    const rate = clampNonNeg(line.rate);
    const pcs = Math.max(0, Math.round(toNum(line.pcs, 0)));
    const deductWeight = unit === 'flat' ? false : line.deductWeight !== false;

    let weightGrams = 0;
    let amount = 0;
    if (unit === 'ct') {
      weightGrams = round3(weight * CARAT_TO_GRAM);
      amount = round2(weight * rate);
    } else if (unit === 'g') {
      weightGrams = round3(weight);
      amount = round2(weight * rate);
    } else {
      weightGrams = 0;
      amount = round2(rate);
    }

    return {
      unit,
      weight,
      rate,
      pcs,
      deductWeight,
      weightGrams,
      amount,
    };
  }

  function computeTaxSplit(metalTaxable, labourTaxable, taxConfig) {
    // Always apply direct add-on margin percentage (e.g. 1000 + 25% = 1250)
    const mode = 'composite';
    const inclusive = false;
    const displayStyle = 'simple';
    const compositeRate = clampNonNeg(taxConfig ? taxConfig.compositeRate : 3);
    const metalRate = clampNonNeg(taxConfig ? taxConfig.metalRate : 3);
    const labourRate = clampNonNeg(taxConfig ? taxConfig.labourRate : 5);

    const rawTotal = round2(metalTaxable + labourTaxable);
    const taxLines = [];

    if (mode === 'none' || rawTotal <= 0) {
      return {
        mode,
        inclusive,
        taxableTotal: rawTotal,
        metalTaxable: round2(metalTaxable),
        labourTaxable: round2(labourTaxable),
        totalTax: 0,
        finalTotal: rawTotal,
        taxLines: [],
      };
    }

    if (mode === 'composite') {
      let taxableTotal = rawTotal;
      let totalTax = 0;
      if (inclusive) {
        taxableTotal = round2(rawTotal / (1 + compositeRate / 100));
        totalTax = round2(rawTotal - taxableTotal);
      } else {
        totalTax = round2(rawTotal * (compositeRate / 100));
      }

      if (compositeRate > 0) {
        if (displayStyle === 'cgst_sgst') {
          const halfRate = round2(compositeRate / 2);
          const part1 = round2(totalTax / 2);
          const part2 = round2(totalTax - part1);
          taxLines.push({ label: `Margin Part 1 (${halfRate}%)`, rate: halfRate, amount: part1 });
          taxLines.push({ label: `Margin Part 2 (${halfRate}%)`, rate: halfRate, amount: part2 });
        } else {
          taxLines.push({ label: `Margin (${compositeRate}%)`, rate: compositeRate, amount: totalTax });
        }
      }

      return {
        mode,
        inclusive,
        taxableTotal,
        metalTaxable: inclusive && rawTotal > 0 ? round2(metalTaxable / (1 + compositeRate / 100)) : round2(metalTaxable),
        labourTaxable: inclusive && rawTotal > 0 ? round2(labourTaxable / (1 + compositeRate / 100)) : round2(labourTaxable),
        totalTax,
        finalTotal: inclusive ? rawTotal : round2(taxableTotal + totalTax),
        taxLines,
      };
    }

    // Split tax mode (e.g., 3% metal/diamond/stones + 5% labour/making job work)
    let effMetalTaxable = round2(metalTaxable);
    let effLabourTaxable = round2(labourTaxable);
    let metalTax = 0;
    let labourTax = 0;

    if (inclusive) {
      effMetalTaxable = round2(metalTaxable / (1 + metalRate / 100));
      metalTax = round2(metalTaxable - effMetalTaxable);
      effLabourTaxable = round2(labourTaxable / (1 + labourRate / 100));
      labourTax = round2(labourTaxable - effLabourTaxable);
    } else {
      metalTax = round2(effMetalTaxable * (metalRate / 100));
      labourTax = round2(effLabourTaxable * (labourRate / 100));
    }

    if (effMetalTaxable > 0 && metalRate > 0) {
      if (displayStyle === 'cgst_sgst') {
        const half = round2(metalRate / 2);
        const part1 = round2(metalTax / 2);
        const part2 = round2(metalTax - part1);
        taxLines.push({ label: `Metal Margin 1 (${half}%)`, rate: half, amount: part1 });
        taxLines.push({ label: `Metal Margin 2 (${half}%)`, rate: half, amount: part2 });
      } else {
        taxLines.push({ label: `Metal Margin (${metalRate}%)`, rate: metalRate, amount: metalTax });
      }
    }

    if (effLabourTaxable > 0 && labourRate > 0) {
      if (displayStyle === 'cgst_sgst') {
        const half = round2(labourRate / 2);
        const part1 = round2(labourTax / 2);
        const part2 = round2(labourTax - part1);
        taxLines.push({ label: `Labour Margin 1 (${half}%)`, rate: half, amount: part1 });
        taxLines.push({ label: `Labour Margin 2 (${half}%)`, rate: half, amount: part2 });
      } else {
        taxLines.push({ label: `Labour Margin (${labourRate}%)`, rate: labourRate, amount: labourTax });
      }
    }

    const totalTax = round2(metalTax + labourTax);
    const taxableTotal = round2(effMetalTaxable + effLabourTaxable);
    return {
      mode,
      inclusive,
      taxableTotal,
      metalTaxable: effMetalTaxable,
      labourTaxable: effLabourTaxable,
      totalTax,
      finalTotal: inclusive ? rawTotal : round2(taxableTotal + totalTax),
      taxLines,
    };
  }

  function calculateItem(item, settings) {
    const qty = Math.max(1, Math.round(toNum(item.qty, 1)));
    const purity = getPurityInfo(item.purityId || '22K', item.customPurityPct);
    const goldRatePerGram = getGoldRatePerGram(settings, purity.id, item.customPurityPct);

    const diamonds = (item.diamonds || []).map((d) => ({
      ...d,
      calc: calculateDiamondLine(d),
    }));
    const stones = (item.stones || []).map((s) => ({
      ...s,
      calc: calculateStoneLine(s),
    }));

    const diamondTotalCt = round3(diamonds.reduce((acc, d) => acc + d.calc.weightCt, 0));
    const diamondTotalGrams = round3(diamonds.reduce((acc, d) => acc + d.calc.weightGrams, 0));
    const diamondDeductGrams = round3(
      diamonds.reduce((acc, d) => acc + (d.calc.deductWeight ? d.calc.weightGrams : 0), 0)
    );
    const diamondValuePerUnit = round2(diamonds.reduce((acc, d) => acc + d.calc.amount, 0));
    const diamondCertPerUnit = round2(diamonds.reduce((acc, d) => acc + d.calc.certFee, 0));

    const stoneTotalGrams = round3(stones.reduce((acc, s) => acc + s.calc.weightGrams, 0));
    const stoneDeductGrams = round3(
      stones.reduce((acc, s) => acc + (s.calc.deductWeight ? s.calc.weightGrams : 0), 0)
    );
    const stoneValuePerUnit = round2(stones.reduce((acc, s) => acc + s.calc.amount, 0));

    const totalDeductGrams = round3(diamondDeductGrams + stoneDeductGrams);
    const weightMode = item.weightMode === 'gross' ? 'gross' : 'net';

    let grossWeight = 0;
    let netWeight = 0;
    let weightWarning = '';

    if (weightMode === 'gross') {
      grossWeight = round3(clampNonNeg(item.grossWeight));
      if (grossWeight > 0 && totalDeductGrams > grossWeight) {
        netWeight = 0;
        weightWarning = `Deducted stone weight (${formatWeight(totalDeductGrams)} g) exceeds gross weight (${formatWeight(grossWeight)} g).`;
      } else {
        netWeight = round3(Math.max(0, grossWeight - totalDeductGrams));
      }
    } else {
      netWeight = round3(clampNonNeg(item.netWeight));
      grossWeight = round3(netWeight + totalDeductGrams);
    }

    const goldValuePerUnit = round2(netWeight * goldRatePerGram);

    // Wastage removed
    const wastageMode = 'none';
    const wastageInput = 0;
    const wastageGrams = 0;
    const wastageValuePerUnit = 0;

    // Labour / Making charges
    const labourMode = item.labourMode || 'none';
    const labourInput = clampNonNeg(item.labourValue);
    let labourValuePerUnit = 0;
    if (labourMode === 'per_gram') {
      labourValuePerUnit = round2(netWeight * labourInput);
    } else if (labourMode === 'percent') {
      labourValuePerUnit = round2(goldValuePerUnit * (labourInput / 100));
    } else if (labourMode === 'flat') {
      labourValuePerUnit = round2(labourInput);
    }

    // Other fees (BIS hallmarking charge removed)
    const otherFeePerUnit = clampNonNeg(item.otherFee);
    const hallmarkFeePerUnit = 0;
    const extraChargesPerUnit = round2(otherFeePerUnit);

    // Scale by qty
    const goldValue = round2(goldValuePerUnit * qty);
    const wastageValue = round2(wastageValuePerUnit * qty);
    const diamondValue = round2(diamondValuePerUnit * qty);
    const stoneValue = round2(stoneValuePerUnit * qty);
    const labourValue = round2(labourValuePerUnit * qty);
    const hallmarkFee = round2(hallmarkFeePerUnit * qty);
    const otherFee = round2(otherFeePerUnit * qty);
    const extraCharges = round2(extraChargesPerUnit * qty);

    const grossSubtotal = round2(goldValue + wastageValue + diamondValue + stoneValue + labourValue + extraCharges);

    // Discount allocation (keeps split-tax GST accurate)
    const discountMode = item.discountMode || 'none';
    const discountInput = clampNonNeg(item.discountValue);
    let metalBeforeDiscount = round2(goldValue + wastageValue + diamondValue + stoneValue + extraCharges);
    let labourBeforeDiscount = labourValue;
    let discountAmount = 0;

    if (discountMode === 'labour_percent' && labourValue > 0) {
      discountAmount = round2(Math.min(labourValue, labourValue * (Math.min(100, discountInput) / 100)));
      labourBeforeDiscount = round2(labourValue - discountAmount);
    } else if (discountMode === 'total_percent' && grossSubtotal > 0) {
      const pct = Math.min(100, discountInput) / 100;
      const mDisc = round2(metalBeforeDiscount * pct);
      const lDisc = round2(labourBeforeDiscount * pct);
      discountAmount = round2(mDisc + lDisc);
      metalBeforeDiscount = round2(metalBeforeDiscount - mDisc);
      labourBeforeDiscount = round2(labourBeforeDiscount - lDisc);
    } else if (discountMode === 'flat' && grossSubtotal > 0) {
      discountAmount = round2(Math.min(grossSubtotal, discountInput));
      const mShare = metalBeforeDiscount / grossSubtotal;
      const mDisc = round2(discountAmount * mShare);
      const lDisc = round2(discountAmount - mDisc);
      metalBeforeDiscount = round2(Math.max(0, metalBeforeDiscount - mDisc));
      labourBeforeDiscount = round2(Math.max(0, labourBeforeDiscount - lDisc));
    }

    const subtotalAfterDiscount = round2(metalBeforeDiscount + labourBeforeDiscount);
    const taxResult = computeTaxSplit(metalBeforeDiscount, labourBeforeDiscount, settings.tax);

    const totalNetWeight = round3(netWeight * qty);
    const totalGrossWeight = round3(grossWeight * qty);
    const effectiveRatePerGram = totalNetWeight > 0 ? round2(taxResult.finalTotal / totalNetWeight) : 0;

    return {
      qty,
      purity,
      goldRatePerGram,
      weightMode,
      grossWeight,
      netWeight,
      totalGrossWeight,
      totalNetWeight,
      weightWarning,
      diamonds,
      stones,
      diamondTotalCt,
      diamondTotalGrams,
      diamondDeductGrams,
      diamondCertPerUnit,
      stoneTotalGrams,
      stoneDeductGrams,
      totalDeductGrams,
      goldValuePerUnit,
      goldValue,
      wastageMode,
      wastageInput,
      wastageGrams,
      wastageValue,
      labourMode,
      labourInput,
      labourValue,
      diamondValue,
      stoneValue,
      hallmarkFee,
      otherFee,
      extraCharges,
      grossSubtotal,
      discountMode,
      discountInput,
      discountAmount,
      metalTaxableInput: metalBeforeDiscount,
      labourTaxableInput: labourBeforeDiscount,
      subtotalAfterDiscount,
      tax: taxResult,
      finalTotal: taxResult.finalTotal,
      effectiveRatePerGram,
    };
  }

  function calculateOldGoldLine(line, settings) {
    const grossWeight = clampNonNeg(line.grossWeight);
    const stoneWeight = clampNonNeg(line.stoneWeight);
    const netWeight = round3(Math.max(0, grossWeight - stoneWeight));
    const purityPct = Math.min(100, clampNonNeg(line.purityPct));
    const meltingLossPct = Math.min(100, clampNonNeg(line.meltingLossPct));
    const effectiveFineWeight = round3(netWeight * (purityPct / 100) * (1 - meltingLossPct / 100));
    const base24 = clampNonNeg(settings.gold24kPerGram);
    const hasCustomRate =
      line.customRatePerGram !== null &&
      line.customRatePerGram !== undefined &&
      line.customRatePerGram !== '' &&
      Number.isFinite(Number(line.customRatePerGram)) &&
      Number(line.customRatePerGram) >= 0;

    let value = 0;
    let effectiveRatePerNetGram = 0;
    let rateUsed24k = base24;

    if (hasCustomRate) {
      effectiveRatePerNetGram = round2(Number(line.customRatePerGram));
      value = round2(netWeight * (1 - meltingLossPct / 100) * effectiveRatePerNetGram);
      rateUsed24k = null;
    } else {
      value = round2(effectiveFineWeight * base24);
      effectiveRatePerNetGram = netWeight > 0 ? round2(value / netWeight) : 0;
    }

    return {
      grossWeight,
      stoneWeight,
      netWeight,
      purityPct,
      meltingLossPct,
      effectiveFineWeight,
      rateUsed24k,
      effectiveRatePerNetGram,
      value,
    };
  }

  function calculateBill(items, oldGoldLines, settings) {
    const itemResults = (items || []).map((item) => ({
      item,
      calc: calculateItem(item, settings),
    }));

    const oldGoldResults = (oldGoldLines || []).map((line) => ({
      line,
      calc: calculateOldGoldLine(line, settings),
    }));

    const totalQty = itemResults.reduce((s, r) => s + r.calc.qty, 0);
    const totalGrossWeight = round3(itemResults.reduce((s, r) => s + r.calc.totalGrossWeight, 0));
    const totalNetWeight = round3(itemResults.reduce((s, r) => s + r.calc.totalNetWeight, 0));
    const totalDiamondCt = round3(itemResults.reduce((s, r) => s + r.calc.diamondTotalCt * r.calc.qty, 0));

    const goldValue = round2(itemResults.reduce((s, r) => s + r.calc.goldValue, 0));
    const wastageValue = round2(itemResults.reduce((s, r) => s + r.calc.wastageValue, 0));
    const diamondValue = round2(itemResults.reduce((s, r) => s + r.calc.diamondValue, 0));
    const stoneValue = round2(itemResults.reduce((s, r) => s + r.calc.stoneValue, 0));
    const labourValue = round2(itemResults.reduce((s, r) => s + r.calc.labourValue, 0));
    const extraCharges = round2(itemResults.reduce((s, r) => s + r.calc.extraCharges, 0));
    const discountAmount = round2(itemResults.reduce((s, r) => s + r.calc.discountAmount, 0));

    const metalTaxableInput = round2(itemResults.reduce((s, r) => s + r.calc.metalTaxableInput, 0));
    const labourTaxableInput = round2(itemResults.reduce((s, r) => s + r.calc.labourTaxableInput, 0));

    const billTax = computeTaxSplit(metalTaxableInput, labourTaxableInput, settings.tax);
    const oldGoldTotal = round2(oldGoldResults.reduce((s, r) => s + r.calc.value, 0));
    const rawNetPayable = round2(billTax.finalTotal - oldGoldTotal);

    let roundOffAmount = 0;
    let netPayable = rawNetPayable;
    if (settings.roundOff) {
      netPayable = Math.round(rawNetPayable);
      roundOffAmount = round2(netPayable - rawNetPayable);
    }

    return {
      itemResults,
      oldGoldResults,
      totalQty,
      totalGrossWeight,
      totalNetWeight,
      totalDiamondCt,
      goldValue,
      wastageValue,
      diamondValue,
      stoneValue,
      labourValue,
      extraCharges,
      discountAmount,
      grossSubtotal: round2(goldValue + wastageValue + diamondValue + stoneValue + labourValue + extraCharges),
      subtotalAfterDiscount: round2(metalTaxableInput + labourTaxableInput),
      tax: billTax,
      invoiceTotal: billTax.finalTotal,
      oldGoldTotal,
      rawNetPayable,
      roundOffAmount,
      netPayable,
    };
  }

  return {
    CARAT_TO_GRAM,
    PURITY_PRESETS,
    DEFAULT_DIAMOND_GRADES,
    DEFAULT_STONE_PRESETS,
    CURRENCIES,
    createDefaultSettings,
    toNum,
    clampNonNeg,
    round2,
    round3,
    getCurrencyMeta,
    formatMoney,
    formatWeight,
    getPurityInfo,
    getGoldRatePerGram,
    calculateDiamondLine,
    calculateStoneLine,
    computeTaxSplit,
    calculateItem,
    calculateOldGoldLine,
    calculateBill,
  };
});
