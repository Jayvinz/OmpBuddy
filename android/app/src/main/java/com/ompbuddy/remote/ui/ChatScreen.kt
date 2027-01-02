package com.ompbuddy.remote.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.ompbuddy.remote.shared.data.RepositoryState
import com.ompbuddy.remote.shared.data.SessionUiState
import com.ompbuddy.remote.shared.data.ToolState
import com.ompbuddy.remote.shared.protocol.UiMessage
import com.ompbuddy.remote.shared.protocol.boolOrNull
import com.ompbuddy.remote.shared.protocol.stringOrNull
import com.ompbuddy.remote.shared.protocol.textOf
import com.ompbuddy.remote.shared.protocol.thinkingOf
import com.ompbuddy.remote.shared.protocol.titleOf
import com.ompbuddy.remote.shared.protocol.toolCalls
import com.ompbuddy.remote.shared.protocol.toolResults
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    state: RepositoryState,
    session: SessionUiState,
    onBack: () -> Unit,
    onLoadOlder: () -> Unit,
    onSend: suspend (String, String?) -> Boolean,
    onAbort: () -> Unit,
    onRefresh: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var input by rememberSaveable { mutableStateOf("") }
    var runningMode by rememberSaveable { mutableStateOf("followUp") }
    var sending by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()
    val messages = session.messages
    val headerCount = if (session.hasMore) 1 else 0
    val lastMessageSignature = messages.lastOrNull()?.let { "${it.key}:${it.streaming}:${it.content}" } ?: ""

    LaunchedEffect(messages.size, lastMessageSignature) {
        val total = headerCount + messages.size
        if (total > 0) listState.animateScrollToItem(total - 1)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "返回")
                    }
                },
                title = {
                    Column {
                        Text(
                            titleOf(session.title),
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            (if (session.running) "运行中" else "空闲") + " · " + connectionText(state.connectionState),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                },
                actions = {
                    if (session.running) {
                        TextButton(onClick = onAbort) { Text("停止") }
                    }
                    IconButton(onClick = onRefresh) {
                        Icon(Icons.Default.Refresh, contentDescription = "刷新")
                    }
                }
            )
        },
        bottomBar = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .imePadding()
                    .padding(8.dp)
            ) {
                val queueCount = session.queue.steering.size + session.queue.followUp.size
                if (queueCount > 0) {
                    Text(
                        "排队中：$queueCount 条",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp)
                    )
                }
                if (session.running) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        FilterChip(
                            selected = runningMode == "followUp",
                            onClick = { runningMode = "followUp" },
                            label = { Text("排队") }
                        )
                        FilterChip(
                            selected = runningMode == "steer",
                            onClick = { runningMode = "steer" },
                            label = { Text("引导") }
                        )
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = input,
                        onValueChange = { input = it },
                        modifier = Modifier.weight(1f),
                        placeholder = { Text("输入消息…") },
                        maxLines = 4,
                        enabled = !sending
                    )
                    Spacer(Modifier.width(8.dp))
                    Button(
                        onClick = {
                            val text = input
                            if (text.isBlank() || sending) return@Button
                            sending = true
                            scope.launch {
                                val ok = onSend(text, if (session.running) runningMode else null)
                                if (ok) input = ""
                                sending = false
                            }
                        },
                        enabled = input.isNotBlank() && !sending
                    ) {
                        Text("发送")
                    }
                }
            }
        }
    ) { padding ->
        if (session.loading) {
            Box(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator()
            }
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize(),
                contentPadding = PaddingValues(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (session.hasMore) {
                    item(key = "load-older") {
                        Box(
                            modifier = Modifier.fillMaxWidth(),
                            contentAlignment = Alignment.Center
                        ) {
                            if (session.loadingOlder) {
                                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                            } else {
                                TextButton(onClick = onLoadOlder) { Text("加载更早消息") }
                            }
                        }
                    }
                }
                itemsIndexed(
                    items = messages,
                    key = { index, message -> "${message.key}#$index" }
                ) { _, message ->
                    MessageItem(message = message, toolStates = session.toolStates)
                }
            }
        }
    }
}

@Composable
private fun MessageItem(message: UiMessage, toolStates: Map<String, ToolState>) {
    if (message.role == "user") {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End
        ) {
            Surface(
                color = MaterialTheme.colorScheme.primaryContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.widthIn(max = 320.dp)
            ) {
                Text(
                    textOf(message),
                    modifier = Modifier.padding(10.dp),
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }
        return
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        val thinking = thinkingOf(message)
        if (thinking.isNotBlank()) {
            var expanded by remember(message.key) { mutableStateOf(false) }
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { expanded = !expanded }
            ) {
                Column(Modifier.padding(8.dp)) {
                    Text(
                        if (expanded) "思考过程（点击收起）" else "思考过程（点击展开）",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (expanded) {
                        Spacer(Modifier.size(4.dp))
                        Text(
                            thinking,
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }
        }

        for (call in toolCalls(message)) {
            val id = call.stringOrNull("id") ?: ""
            val name = call.stringOrNull("name") ?: "tool"
            val args = call["arguments"]?.toString() ?: ""
            val toolState = toolStates[id]
            val status = when {
                toolState?.phase == "end" -> if (toolState.isError) "失败" else "完成"
                toolState != null -> "运行中"
                message.streaming -> "运行中"
                else -> "完成"
            }
            val statusColor = if (toolState?.isError == true) {
                MaterialTheme.colorScheme.error
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            }
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "工具：$name",
                            style = MaterialTheme.typography.labelLarge,
                            modifier = Modifier.weight(1f)
                        )
                        Text(status, style = MaterialTheme.typography.labelSmall, color = statusColor)
                    }
                    if (args.length > 2 && args != "{}") {
                        Text(
                            args.take(400),
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 4,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    val resultText = toolState?.result ?: toolState?.partialResult
                    if (!resultText.isNullOrBlank()) {
                        Text(
                            resultText.take(600),
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace,
                            color = if (toolState?.isError == true) {
                                MaterialTheme.colorScheme.error
                            } else {
                                MaterialTheme.colorScheme.onSurface
                            },
                            maxLines = 6,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        for (result in toolResults(message)) {
            val text = result.stringOrNull("text") ?: ""
            val isError = result.boolOrNull("isError") ?: false
            val name = result.stringOrNull("toolName") ?: "tool"
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(8.dp)) {
                    Text(
                        "结果：$name" + if (isError) "（错误）" else "",
                        style = MaterialTheme.typography.labelMedium,
                        color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (text.isNotBlank()) {
                        Text(
                            text.take(2000),
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace,
                            color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
                        )
                    }
                }
            }
        }

        val text = textOf(message)
        if (text.isNotBlank()) {
            Text(
                text,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.fillMaxWidth()
            )
        }

        if (message.streaming) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 2.dp)
                Spacer(Modifier.width(6.dp))
                Text(
                    "生成中…",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        if (!message.errorMessage.isNullOrBlank()) {
            Text(
                "错误：${message.errorMessage}",
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall
            )
        }
    }
}
