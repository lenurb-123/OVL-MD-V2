// Instance Sequelize UNIQUE partagée par tous les modèles.
// (L'original créait 18 instances/pools séparés, ce qui saturait les bases PostgreSQL gratuites.)
const { Sequelize } = require("sequelize");
const config = require("../set");

const sequelize = config.DATABASE
  ? new Sequelize(config.DATABASE, {
      dialect: "postgres",
      protocol: "postgres",
      dialectOptions: {
        ssl: { require: true, rejectUnauthorized: !config.DB_SSL_INSECURE }
      },
      pool: { max: 5, min: 0, idle: 10000, acquire: 30000 },
      logging: false
    })
  : new Sequelize({ dialect: "sqlite", storage: require("path").join(require("../lib/donnees").DOSSIER, "database.db"), logging: false });

module.exports = sequelize;
