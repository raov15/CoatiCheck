package com.coati.checador.feature.deviceauth.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel

@Composable
fun DeviceAuthScreen(
    onBack: () -> Unit,
    onReady: (String) -> Unit = {},
    logo: @Composable () -> Unit = {},
    viewModel: DeviceAuthViewModel = hiltViewModel()
) {
    val state by viewModel.state.collectAsState()
    val uriHandler = LocalUriHandler.current
    var linkError by remember { mutableStateOf<String?>(null) }
    val navy = Color(0xFF173859)
    val teal = Color(0xFF009D92)
    LaunchedEffect(state.destination) { state.destination?.let(onReady) }
    Box(
        modifier = Modifier.fillMaxSize().background(
            Brush.verticalGradient(listOf(Color(0xFFE9F9FC), Color(0xFFF6FCFF), Color(0xFFDDF6F8)))
        )
    ) {
        Column(
            modifier = Modifier.fillMaxSize().safeDrawingPadding().imePadding()
                .verticalScroll(rememberScrollState()).padding(horizontal = 28.dp, vertical = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            CompositionLocalProvider(LocalContentColor provides navy) { logo() }
            Spacer(Modifier.height(8.dp))
            Text(
                "Tecnología que evoluciona con tu empresa",
                color = navy, fontSize = 12.sp, textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(40.dp))
            Text(
                "Ingresa tu código de enrolamiento.",
                color = navy, style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(28.dp))
            OutlinedTextField(
                value = state.enrollmentCode,
                onValueChange = viewModel::updateEnrollmentCode,
                label = { Text("Código de enrolamiento") },
                placeholder = { Text("Ingresa tu código aquí") },
                singleLine = true,
                enabled = !state.isLoading,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = Color.White,
                    unfocusedContainerColor = Color.White,
                    focusedBorderColor = teal,
                    unfocusedBorderColor = Color(0xFFBDCEDD),
                    focusedLabelColor = navy,
                    unfocusedLabelColor = navy,
                    focusedPlaceholderColor = Color(0xFF667789),
                    unfocusedPlaceholderColor = Color(0xFF667789),
                    focusedTextColor = navy,
                    unfocusedTextColor = navy
                )
            )
            Spacer(Modifier.height(20.dp))
            Button(
                onClick = viewModel::enroll,
                enabled = !state.isLoading && state.enrollmentCode.isNotBlank(),
                modifier = Modifier.fillMaxWidth().height(56.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = navy, contentColor = Color.White)
            ) {
                if (state.isLoading) {
                    CircularProgressIndicator(Modifier.size(22.dp), color = Color.White)
                } else {
                    Text("Entrar", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                }
            }
            state.errorMessage?.let {
                Spacer(Modifier.height(12.dp))
                Text(it, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
            }
            Spacer(Modifier.height(40.dp))
            TextButton(onClick = {
                try {
                    uriHandler.openUri("https://cooatii.com/")
                    linkError = null
                } catch (error: Exception) {
                    linkError = "Abre https://cooatii.com/ en tu navegador."
                }
            }) {
                Text("cooatii.com", color = teal, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            }
            linkError?.let { Text(it, color = navy, textAlign = TextAlign.Center) }
        }
    }
}
