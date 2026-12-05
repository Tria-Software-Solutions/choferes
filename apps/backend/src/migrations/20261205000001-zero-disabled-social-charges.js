"use strict";

/**
 * Ensure existing pay slips with CCSS social charges disabled do not carry
 * a non-zero socialCharges deduction or manualFields entry.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      UPDATE payments
      SET
        "totalPayable" = ROUND(("totalPayable" + "socialCharges")::numeric, 2),
        "socialCharges" = 0,
        "manualFields" = COALESCE("manualFields"::jsonb - 'socialCharges', '[]'::jsonb)
      WHERE "applySocialCharges" = false
        AND ("socialCharges" <> 0 OR "manualFields"::jsonb ? 'socialCharges')
    `);
  },

  down: async () => {
    // Irreversible data cleanup: prior socialCharges values are not retained.
  },
};
