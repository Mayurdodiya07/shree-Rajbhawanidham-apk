import 'dart:async';

import 'package:chewie/chewie.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:video_player/video_player.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/theme.dart';

/// In-app lecture player: play / pause, seek bar, 0.5x-2x speed, full screen. It remembers where the student
/// stopped (on the server, with a local copy as a fallback) so the next open resumes from there, and reports
/// how long the lecture was really watched. A lecture counts as completed only after ~90% has been played.
class VideoPlayerScreen extends StatefulWidget {
  const VideoPlayerScreen({super.key, required this.id, required this.title, required this.url, this.startSeconds = 0});

  final String id;
  final String title;
  final String url;

  /// Last saved position from the server (0 = none); the larger of this and the local copy is used.
  final int startSeconds;

  @override
  State<VideoPlayerScreen> createState() => _VideoPlayerScreenState();
}

class _VideoPlayerScreenState extends State<VideoPlayerScreen> {
  VideoPlayerController? _video;
  ChewieController? _chewie;
  Timer? _saver;
  String? _error;

  String get _key => 'video_pos_${widget.id}';

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    setState(() => _error = null);
    try {
      final prefs = await SharedPreferences.getInstance();
      final local = prefs.getInt(_key) ?? 0;
      final saved = Duration(seconds: widget.startSeconds > local ? widget.startSeconds : local);

      final video = VideoPlayerController.networkUrl(Uri.parse(widget.url));
      await video.initialize();

      // Restart from the beginning if they had (almost) finished it
      final resumeAt = saved > Duration.zero && saved < video.value.duration - const Duration(seconds: 10) ? saved : Duration.zero;

      final chewie = ChewieController(
        videoPlayerController: video,
        autoPlay: true,
        startAt: resumeAt,
        allowFullScreen: true,
        allowMuting: true,
        allowPlaybackSpeedChanging: true,
        playbackSpeeds: const [0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
        allowedScreenSleep: false,
        deviceOrientationsAfterFullScreen: const [],
        materialProgressColors: ChewieProgressColors(
          playedColor: kOrange,
          handleColor: kOrange,
          bufferedColor: Colors.white54,
          backgroundColor: Colors.white24,
        ),
        errorBuilder: (context, message) => Center(child: Text('${tr('cannotPlay')}\n$message', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70))),
      );

      if (!mounted) {
        chewie.dispose();
        await video.dispose();
        return;
      }
      setState(() {
        _video = video;
        _chewie = chewie;
      });
      _saver = Timer.periodic(const Duration(seconds: 15), (_) => _savePosition(playedTick: true));
    } catch (e) {
      if (mounted) setState(() => _error = tr('videoLoadFailed'));
    }
  }

  Future<void> _savePosition({bool playedTick = false}) async {
    final v = _video;
    if (v == null || !v.value.isInitialized) return;
    final pos = v.value.position.inSeconds;
    final dur = v.value.duration.inSeconds;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_key, pos);
    try {
      // "watched" is only counted while the video is actually playing
      await Api.instance.post('/student/progress', {
        'material': widget.id,
        'position': pos,
        'duration': dur,
        'watched': playedTick && v.value.isPlaying ? 15 : 0,
      });
    } catch (_) {
      /* offline: the local copy above still lets the student resume on this phone */
    }
  }

  @override
  void dispose() {
    _saver?.cancel();
    _savePosition();
    _chewie?.dispose();
    _video?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        title: Text(widget.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
      ),
      body: SafeArea(
        child: Center(
          child: _error != null
              ? Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.error_outline, color: Colors.white54, size: 44),
                      const SizedBox(height: 12),
                      Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
                      const SizedBox(height: 16),
                      OutlinedButton.icon(
                        onPressed: _init,
                        icon: const Icon(Icons.refresh),
                        label: Text(tr('tryAgain')),
                        style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white54)),
                      ),
                    ],
                  ),
                )
              : _chewie == null
                  ? const CircularProgressIndicator(color: kOrange)
                  : AspectRatio(aspectRatio: _video!.value.aspectRatio, child: Chewie(controller: _chewie!)),
        ),
      ),
    );
  }
}
