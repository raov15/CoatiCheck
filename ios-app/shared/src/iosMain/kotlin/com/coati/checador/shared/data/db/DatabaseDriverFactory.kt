package com.coati.checador.shared.data.db

import app.cash.sqldelight.db.SqlDriver
import app.cash.sqldelight.driver.native.NativeSqliteDriver

actual class DatabaseDriverFactory {
    actual fun createDriver(): SqlDriver {
        return NativeSqliteDriver(
            CoatiDatabase.Schema,
            "coati.db",
            maxReaderConnections = 4,
            onConfiguration = { configuration ->
                configuration.copy(
                    extendedConfig = configuration.extendedConfig.copy(
                        foreignKeyConstraints = true,
                        busyTimeout = 5000
                    )
                )
            }
        )
    }
}
