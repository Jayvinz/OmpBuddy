package com.ompbuddy.remote.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.ompbuddy.remote.shared.data.PendingUi
import com.ompbuddy.remote.shared.protocol.UiRequest
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Composable
fun ApprovalDialog(
    pending: PendingUi,
    onRespond: suspend (JsonObject) -> Boolean
) {
    val request = pending.request
    val scope = rememberCoroutineScope()
    var submitting by remember(request.id) { mutableStateOf(false) }

    val submit: (JsonObject) -> Unit = { response ->
        if (!submitting) {
            submitting = true
            scope.launch {
                val ok = onRespond(response)
                if (!ok) submitting = false
            }
        }
    }

    Dialog(
        onDismissRequest = { },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .padding(16.dp),
            shape = RoundedCornerShape(16.dp),
            tonalElevation = 4.dp,
            color = MaterialTheme.colorScheme.surface
        ) {
            Column(
                modifier = Modifier
                    .padding(16.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(
                    request.title?.takeIf { it.isNotBlank() } ?: approvalTitle(request.method),
                    style = MaterialTheme.typography.titleLarge
                )
                val message = request.message
                if (!message.isNullOrBlank()) {
                    Text(message, style = MaterialTheme.typography.bodyMedium)
                }
                if (request.approval) {
                    Text(
                        "选择非批准项或取消均视为拒绝",
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.labelMedium
                    )
                }
                if (!request.planFilePath.isNullOrBlank()) {
                    Text(
                        "计划文件：${request.planFilePath}",
                        style = MaterialTheme.typography.bodySmall,
                        fontFamily = FontFamily.Monospace
                    )
                }
                when (request.method) {
                    "select" -> SelectBody(request, submitting, submit)
                    "confirm" -> ConfirmBody(request, submitting, submit)
                    "input", "editor" -> InputBody(request, submitting, submit)
                    "ask" -> AskBody(request, submitting, submit)
                    "form" -> FormBody(submitting, submit)
                    else -> {
                        Text("不支持的审批类型：${request.method}")
                        CancelButtonRow(submitting, submit)
                    }
                }
            }
        }
    }
}

@Composable
private fun SelectBody(request: UiRequest, submitting: Boolean, submit: (JsonObject) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (request.options.isEmpty()) {
            Text("没有可选项", style = MaterialTheme.typography.bodySmall)
        }
        request.options.forEachIndexed { index, option ->
            val detail = request.optionDetails.getOrNull(index)
            OutlinedButton(
                onClick = { submit(buildJsonObject { put("value", option) }) },
                enabled = !submitting,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.fillMaxWidth()) {
                    Text(option)
                    if (!detail?.description.isNullOrBlank()) {
                        Text(
                            detail!!.description!!,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End
        ) {
            OutlinedButton(
                onClick = { submit(buildJsonObject { put("cancelled", true) }) },
                enabled = !submitting
            ) {
                Text("取消")
            }
        }
    }
}

@Composable
private fun ConfirmBody(request: UiRequest, submitting: Boolean, submit: (JsonObject) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)
    ) {
        OutlinedButton(
            onClick = { submit(buildJsonObject { put("confirmed", false) }) },
            enabled = !submitting
        ) {
            Text("取消")
        }
        Button(
            onClick = { submit(buildJsonObject { put("confirmed", true) }) },
            enabled = !submitting
        ) {
            Text("确认")
        }
    }
}

@Composable
private fun InputBody(request: UiRequest, submitting: Boolean, submit: (JsonObject) -> Unit) {
    var text by remember(request.id) { mutableStateOf(request.prefill ?: "") }
    OutlinedTextField(
        value = text,
        onValueChange = { text = it },
        label = { Text(if (request.secret) "输入密钥" else "输入") },
        placeholder = request.placeholder?.let { { Text(it) } },
        visualTransformation = if (request.secret) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = if (request.secret) KeyboardType.Password else KeyboardType.Text),
        singleLine = request.method == "input",
        minLines = if (request.method == "editor") 4 else 1,
        enabled = !submitting,
        modifier = Modifier.fillMaxWidth()
    )
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)
    ) {
        OutlinedButton(
            onClick = { submit(buildJsonObject { put("cancelled", true) }) },
            enabled = !submitting
        ) {
            Text("取消")
        }
        Button(
            onClick = { submit(buildJsonObject { put("value", text) }) },
            enabled = !submitting
        ) {
            Text("确定")
        }
    }
}

@Composable
private fun AskBody(request: UiRequest, submitting: Boolean, submit: (JsonObject) -> Unit) {
    val selected = remember(request.id) { mutableStateMapOf<String, Set<String>>() }
    val custom = remember(request.id) { mutableStateMapOf<String, String>() }
    val questions = request.questions

    if (questions.isEmpty()) {
        Text("没有可回答的问题", style = MaterialTheme.typography.bodySmall)
    }

    questions.forEach { question ->
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val header = question.header
            if (!header.isNullOrBlank()) {
                Text(
                    header,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary
                )
            }
            Text(question.question, style = MaterialTheme.typography.titleSmall)
            question.options.forEachIndexed { index, option ->
                val checked = selected[question.id]?.contains(option.label) == true
                val toggle = {
                    if (!submitting) {
                        val current = selected[question.id] ?: emptySet()
                        selected[question.id] = if (question.multi) {
                            if (checked) current - option.label else current + option.label
                        } else {
                            setOf(option.label)
                        }
                    }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(enabled = !submitting) { toggle() },
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (question.multi) {
                        Checkbox(checked = checked, onCheckedChange = null, enabled = !submitting)
                    } else {
                        RadioButton(selected = checked, onClick = null, enabled = !submitting)
                    }
                    Column(Modifier.padding(start = 4.dp)) {
                        Text(
                            option.label + if (question.recommended == index) "（推荐）" else "",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        if (!option.description.isNullOrBlank()) {
                            Text(
                                option.description!!,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        if (!option.preview.isNullOrBlank()) {
                            Text(
                                option.preview!!.take(400),
                                style = MaterialTheme.typography.bodySmall,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }
            }
            OutlinedTextField(
                value = custom[question.id] ?: "",
                onValueChange = { custom[question.id] = it },
                placeholder = { Text("或输入自定义回答") },
                enabled = !submitting,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)
    ) {
        OutlinedButton(
            onClick = { submit(buildJsonObject { put("cancelled", true) }) },
            enabled = !submitting
        ) {
            Text("取消")
        }
        if (questions.isNotEmpty()) {
            Button(
                onClick = {
                    val answers = buildJsonArray {
                        for (question in questions) {
                            val chosen = selected[question.id] ?: emptySet()
                            val customText = (custom[question.id] ?: "").trim()
                            val labels = if (!question.multi && customText.isNotEmpty()) {
                                emptyList()
                            } else {
                                question.options.map { it.label }.filter { it in chosen }
                            }
                            add(buildJsonObject {
                                put("id", question.id)
                                put("selectedOptions", buildJsonArray {
                                    for (label in labels) add(JsonPrimitive(label))
                                })
                                if (customText.isNotEmpty()) put("customInput", customText)
                            })
                        }
                    }
                    submit(buildJsonObject { put("answers", answers) })
                },
                enabled = !submitting
            ) {
                Text("提交")
            }
        }
    }
}

@Composable
private fun FormBody(submitting: Boolean, submit: (JsonObject) -> Unit) {
    Text("请在桌面处理此表单", style = MaterialTheme.typography.bodyMedium)
    CancelButtonRow(submitting, submit)
}

@Composable
private fun CancelButtonRow(submitting: Boolean, submit: (JsonObject) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.End
    ) {
        OutlinedButton(
            onClick = { submit(buildJsonObject { put("cancelled", true) }) },
            enabled = !submitting
        ) {
            Text("取消")
        }
    }
}
