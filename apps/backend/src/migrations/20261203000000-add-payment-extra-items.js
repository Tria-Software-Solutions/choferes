"use strict";

/**
 * Free-form rows of the pay slip ("Comprobante de pago"): [{ label, amount }].
 * The amount is signed: positive adds to the total, negative subtracts.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn("payments", "extraItems", {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn("payments", "extraItems");
  },
};
