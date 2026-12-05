"use strict";

/**
 * Optional CCSS social charges toggle per pay slip (off by default).
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn("payments", "applySocialCharges", {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn("payments", "applySocialCharges");
  },
};
